// Wird vom Worker gestartet: node scripts/render.mjs job.json
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const job = JSON.parse(readFileSync(process.argv[2], "utf8"));
const inputProps = job.props;
const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE || undefined;

// Das Bundle wird nur neu gebaut, wenn sich der Quellcode geändert hat.
const hash = createHash("sha1");
for (const dir of ["remotion", "lib", "public/fonts", "public/sfx", "public/logo"]) {
  for (const file of readdirSync(path.join(web, dir)).sort()) {
    const info = statSync(path.join(web, dir, file));
    hash.update(`${dir}/${file}:${info.size}:${info.mtimeMs}`);
  }
}
const stamp = hash.digest("hex");
const marker = path.join(job.bundleDir, ".stamp");
if (!existsSync(marker) || readFileSync(marker, "utf8") !== stamp) {
  rmSync(job.bundleDir, { recursive: true, force: true });
  await bundle({ entryPoint: path.join(web, "remotion/index.ts"), outDir: job.bundleDir, publicDir: path.join(web, "public") });
  writeFileSync(marker, stamp);
}

const shared = { serveUrl: job.bundleDir, inputProps, browserExecutable };
const composition = await selectComposition({ ...shared, id: "Clip" });
console.log(`DURATION ${composition.durationInFrames / composition.fps}`);

await renderStill({
  ...shared, composition, output: job.still, imageFormat: "png",
  frame: Math.min(composition.durationInFrames - 1, Math.round(composition.fps * 1.2)),
});
await renderMedia({
  ...shared, composition, outputLocation: job.video, codec: "h264", crf: 16, pixelFormat: "yuv420p", colorSpace: "bt709",
  imageFormat: "jpeg", jpegQuality: 98, audioCodec: "aac", audioBitrate: "320k", x264Preset: "fast",
  onProgress: ({ progress }) => console.log(`PROGRESS ${progress.toFixed(4)}`),
});
