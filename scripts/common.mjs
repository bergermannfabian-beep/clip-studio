import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const windows = process.platform === "win32";
export const python = path.join(root, ".venv", windows ? "Scripts/python.exe" : "bin/python");
export const works = (cmd, args) => spawnSync(cmd, args, { stdio: "ignore" }).status === 0;
export const ffmpegHint = {
  win32: "winget install Gyan.FFmpeg   (danach Terminal neu öffnen)",
  darwin: "brew install ffmpeg",
}[process.platform] ?? "sudo apt install ffmpeg";
export const stop = (text) => { console.error(`\n✗ ${text}\n`); process.exit(1); };

/** Prüfsumme über Website und Paketlisten. Weicht sie vom letzten Bau ab, muss neu gebaut werden. */
export function sourceHash() {
  const hash = createHash("sha1");
  const skip = new Set(["node_modules", ".next", "next-env.d.ts", "tsconfig.tsbuildinfo"]);
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (skip.has(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else hash.update(entry.name).update(readFileSync(file));
    }
  };
  walk(path.join(root, "web"));
  hash.update(readFileSync(path.join(root, "worker", "requirements.txt")));
  return hash.digest("hex");
}
export const builtMark = path.join(root, "web", ".next", ".clip-studio");
export const outdated = () => !existsSync(builtMark) || readFileSync(builtMark, "utf8") !== sourceHash();
