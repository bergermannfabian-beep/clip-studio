// Hält die App am Laufen und startet sie nach einem Update neu (Code 75).
import { spawn } from "node:child_process";
import path from "node:path";
import { root } from "./common.mjs";

let child;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child?.kill("SIGTERM"));
let restarted = false;
for (;;) {
  child = spawn(process.execPath, [path.join(root, "scripts", "run.mjs"), ...process.argv.slice(2)], {
    cwd: root, stdio: "inherit", env: { ...process.env, ...(restarted ? { NO_OPEN: "1" } : {}) },
  });
  const code = await new Promise((resolve) => child.on("exit", (c) => resolve(c ?? 0)));
  if (code !== 75) process.exit(code);
  restarted = true;
}
