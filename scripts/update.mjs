// Holt neue Versionen aus dem GitHub-Repository in config/update.json.
// .env und data werden nie angefasst. Scheitert ein Update, kommt die alte Version zurück.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { root } from "./common.mjs";

const API = process.env.CLIP_UPDATE_API ?? "https://api.github.com";
const work = path.join(root, ".update");
const state = path.join(root, ".version.json");
const MANAGED = ["worker", "web", "scripts", "config", "package.json", "README.md", "PRIVACY.md", "TERMS.md", ".env.example", ".gitignore"];
const KEEP = new Set(["node_modules", ".next", "next-env.d.ts", "tsconfig.tsbuildinfo", "__pycache__"]);

const read = (file, fallback) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return fallback; } };
const known = () => read(state, { sha: "", skip: "" });
export const version = () => known().sha || "zip";

const token = () => process.env.UPDATE_TOKEN || (existsSync(path.join(root, ".env")) ? readFileSync(path.join(root, ".env"), "utf8").match(/^UPDATE_TOKEN=(\S+)/m)?.[1] : "");
const get = (url, accept) => fetch(API + url, {
  headers: { Accept: accept, "User-Agent": "clip-studio", ...(token() ? { Authorization: `Bearer ${token()}` } : {}) },
  signal: AbortSignal.timeout(60_000),
});

/** Kennung der neuen Version oder null. Ohne Internet läuft die App einfach weiter. */
export async function available() {
  const { repo, branch } = read(path.join(root, "config", "update.json"), {});
  if (!repo || existsSync(path.join(root, ".git"))) return null;
  try {
    const reply = await get(`/repos/${repo}/commits/${branch}`, "application/vnd.github.sha");
    const sha = (await reply.text()).trim();
    const { sha: current, skip } = known();
    return reply.ok && /^[0-9a-f]{40}$/.test(sha) && sha !== current && sha !== skip ? sha : null;
  } catch { return null; }
}

function copy(from, to) {
  for (const name of MANAGED) {
    const source = path.join(from, name);
    if (existsSync(source)) cpSync(source, path.join(to, name), { recursive: true, filter: (s) => !KEEP.has(path.basename(s)) });
  }
}
function clear() {
  for (const name of MANAGED) {
    if (name !== "web") { rmSync(path.join(root, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); continue; }
    for (const entry of existsSync(path.join(root, "web")) ? readdirSync(path.join(root, "web")) : []) {
      if (!KEEP.has(entry)) rmSync(path.join(root, "web", entry), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    }
  }
}
const setup = () => spawnSync(process.execPath, [path.join(root, "scripts", "setup.mjs"), "--update"], { cwd: root, stdio: "inherit" }).status === 0;

/** Lädt und prüft die neue Version, ohne die laufende App anzufassen. */
export async function prepare(sha) {
  const { repo } = read(path.join(root, "config", "update.json"), {});
  console.log("\n↻ Neue Version gefunden, Update wird geladen …");
  try {
    rmSync(work, { recursive: true, force: true });
    mkdirSync(path.join(work, "new"), { recursive: true });
    const reply = await get(`/repos/${repo}/tarball/${sha}`, "application/vnd.github+json");
    if (!reply.ok) throw new Error(`GitHub antwortet mit ${reply.status}`);
    writeFileSync(path.join(work, "new.tgz"), Buffer.from(await reply.arrayBuffer()));
    if (spawnSync("tar", ["-xzf", "new.tgz", "-C", "new", "--strip-components=1"], { cwd: work }).status !== 0) throw new Error("Das Archiv ließ sich nicht entpacken");
    for (const file of ["package.json", "worker/main.py", "web/package-lock.json", "scripts/setup.mjs", "scripts/run.mjs", "scripts/update.mjs"]) {
      if (!existsSync(path.join(work, "new", file))) throw new Error(`In der neuen Version fehlt ${file}`);
    }
    copy(root, path.join(work, "old"));
    return true;
  } catch (error) {
    console.error(`✗ Update nicht möglich: ${error.message}. Die App läuft mit der alten Version weiter.`);
    return false;
  }
}

/** Tauscht die Dateien aus. Vorher muss die App beendet sein. */
export function apply(sha) {
  let done = false;
  try {
    clear();
    copy(path.join(work, "new"), root);
    done = setup();
  } catch (error) { console.error(error.message); }
  if (done) {
    writeFileSync(state, JSON.stringify({ sha, skip: "" }));
    console.log("✓ Update installiert.\n");
  } else {
    console.error("✗ Das Update ist fehlgeschlagen. Die alte Version wird wiederhergestellt.");
    clear();
    copy(path.join(work, "old"), root);
    setup();
    writeFileSync(state, JSON.stringify({ ...known(), skip: sha }));
  }
  rmSync(work, { recursive: true, force: true });
  return done;
}
