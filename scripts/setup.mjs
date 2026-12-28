import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { builtMark, ffmpegHint, python, root, sourceHash, stop, windows, works } from "./common.mjs";

const run = (cmd, args, cwd = root, shell = false) => {
  if (spawnSync(cmd, args, { cwd, stdio: "inherit", shell }).status !== 0) stop(`Fehlgeschlagen: ${cmd} ${args.join(" ")}`);
};

if (process.argv.includes("--ytdlp")) {
  if (!existsSync(python)) stop("Führe zuerst „npm run setup“ aus.");
  run(python, ["-m", "pip", "install", "--upgrade", "yt-dlp[default]"]);
  process.exit(0);
}

if (Number(process.versions.node.split(".")[0]) < 22) stop("Bitte installiere Node.js 22 oder neuer: https://nodejs.org");

console.log("1/4 Python-Umgebung");
if (!existsSync(python)) {
  const check = "import sys; sys.exit(0 if (3, 10) <= sys.version_info[:2] <= (3, 13) else 1)";
  const found = [["python3.13"], ["python3.12"], ["python3.11"], ["python3"], ["python"], ["py", "-3.13"], ["py", "-3.12"], ["py", "-3.11"]]
    .find(([cmd, ...args]) => works(cmd, [...args, "-c", check]));
  if (!found) stop("Python 3.10 bis 3.13 wurde nicht gefunden: https://www.python.org/downloads/");
  run(found[0], [...found.slice(1), "-m", "venv", ".venv"]);
}
run(python, ["-m", "pip", "install", "--quiet", "--upgrade", "pip"]);
run(python, ["-m", "pip", "install", "--quiet", "-r", path.join("worker", "requirements.txt")]);

console.log("2/4 Website-Pakete");
const lock = createHash("sha1").update(readFileSync(path.join(root, "web", "package-lock.json"))).digest("hex");
const mark = path.join(root, "web", "node_modules", ".clip-studio");
if (!existsSync(mark) || readFileSync(mark, "utf8") !== lock) {  // nur bei geänderten Paketen
  run("npm", ["ci", "--no-fund", "--no-audit"], path.join(root, "web"), windows);
  writeFileSync(mark, lock);
}
console.log("3/4 Website bauen");
run("npm", ["run", "build"], path.join(root, "web"), windows);
writeFileSync(builtMark, sourceHash());

console.log("4/4 Einstellungen");
if (!existsSync(path.join(root, ".env"))) copyFileSync(path.join(root, ".env.example"), path.join(root, ".env"));
if (!works("ffmpeg", ["-version"])) console.warn(`\n! ffmpeg fehlt noch. Installiere es mit:\n  ${ffmpegHint}`);
if (!process.argv.includes("--update")) console.log("\n✓ Fertig. Starte die App mit: npm start\n");
