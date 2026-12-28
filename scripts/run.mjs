import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { apply, available, prepare, version } from "./update.mjs";
import { ffmpegHint, outdated, python, root, stop, windows, works } from "./common.mjs";

const dev = process.argv.includes("--dev");
const next = path.join(root, "web", "node_modules", "next", "dist", "bin", "next");
if (!existsSync(python) || !existsSync(next)) stop("Führe zuerst „npm run setup“ aus.");
if (!dev && !existsSync(path.join(root, "web", ".next", "BUILD_ID"))) stop("Die Website ist noch nicht gebaut. Führe „npm run setup“ aus.");
if (!works("ffmpeg", ["-version"])) console.warn(`! ffmpeg fehlt. Installiere es mit: ${ffmpegHint}`);

const updates = !dev && process.env.CLIP_UPDATES !== "off";
if (updates) {
  const sha = await available();
  if (sha && (await prepare(sha)) && apply(sha)) process.exit(75);
}

if (!dev && outdated()) {
  console.log("\n↻ Die Dateien sind neuer als die gebaute Website. Sie wird einmal neu gebaut …\n");
  if (spawnSync(process.execPath, [path.join(root, "scripts", "setup.mjs"), "--update"], { cwd: root, stdio: "inherit" }).status !== 0) stop("Die Website ließ sich nicht bauen.");
}

const openPage = (address) => {
  const [cmd, args] = windows ? ["cmd", ["/c", "start", "", address]] : process.platform === "darwin" ? ["open", [address]] : ["xdg-open", [address]];
  if (!process.env.NO_OPEN) spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
};
const free = (port) => new Promise((resolve) => {
  const probe = createServer().once("error", () => resolve(false)).once("listening", () => probe.close(() => resolve(true)));
  probe.listen(port, "127.0.0.1");
});
/** Nimmt den Wunschport oder den nächsten freien. Läuft die App aus diesem Ordner schon, wird nur die Seite geöffnet. */
async function pick(first, look) {
  for (let port = first; port < first + 20; port++) {
    if (await free(port)) return port;
    if (!look) continue;
    const other = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()).catch(() => null);
    if (other?.folder && path.resolve(other.folder) === path.resolve(root)) {
      console.log(`\n✓ Clip Studio läuft schon in einem anderen Fenster: http://localhost:${port}\n`);
      openPage(`http://localhost:${port}`);
      process.exit(0);
    }
  }
  return stop("Es ist kein freier Port zu finden. Starte den Computer neu und versuche es noch einmal.");
}
const wanted = Number(process.env.PORT ?? 3000);
const port = String(await pick(wanted, true));
process.env.WORKER_PORT = String(await pick(Number(process.env.WORKER_PORT ?? 8787), false));
if (port !== String(wanted)) console.log(`! Port ${wanted} wird von einem anderen Programm benutzt. Clip Studio nimmt ${port}.`);

const children = [
  spawn(python, ["-u", path.join("worker", "main.py")], { cwd: root, stdio: "inherit", env: { ...process.env, CLIP_VERSION: version() } }),
  spawn(process.execPath, [next, dev ? "dev" : "start", "-H", "127.0.0.1", "-p", port], { cwd: path.join(root, "web"), stdio: ["ignore", "ignore", "inherit"] }),
];
let closing = false;
const close = async (code = 0) => {
  if (closing) return;
  closing = true;
  for (const child of children) {
    if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  }
  await Promise.all(children.map((c) => (c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.on("exit", r); setTimeout(r, 5000); }))));
  if (code !== 75) process.exit(code);
};
process.on("SIGINT", () => close());
process.on("SIGTERM", () => close());
children.forEach((child, i) => child.on("exit", () => {
  if (!closing) console.error(i ? `✗ Die Website wurde beendet.` : "✗ Der Video-Worker wurde beendet.");
  close(1);
}));

const url = `http://localhost:${port}`;
for (let i = 0; i < 120 && !closing; i++) {
  await new Promise((r) => setTimeout(r, 500));
  if (await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false)) {
    console.log(`\n✓ Clip Studio läuft: ${url}\n  Beenden mit Strg+C\n`);
    openPage(url);
    break;
  }
}

// Alle 3 Minuten nach Updates sehen, aber nie mitten in einer Analyse, einem Render oder Upload.
while (updates && !closing) {
  await new Promise((r) => setTimeout(r, Number(process.env.CLIP_UPDATE_EVERY ?? 180_000)));
  const ready = (await available());
  if (!ready || closing) continue;
  const idle = await fetch("http://127.0.0.1:" + (process.env.WORKER_PORT ?? "8787") + "/api/busy").then((r) => r.json()).then((b) => b.busy === false, () => false);
  if (!idle) continue;
  if (!(await prepare(ready))) continue;
  await close(75);
  apply(ready);
  process.exit(75);
}
