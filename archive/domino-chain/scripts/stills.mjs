// Usage: node scripts/stills.mjs <compId> <outDir> <scale> <frame...>
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition, openBrowser } from "@remotion/renderer";
import path from "node:path";
import fs from "node:fs";

const [compId, outDir, scaleStr, ...frames] = process.argv.slice(2);
const scale = Number(scaleStr || 1);
fs.mkdirSync(outDir, { recursive: true });
const serveUrl = await bundle({ entryPoint: path.resolve("src/index.ts"), webpackOverride: (c) => c });
const browser = await openBrowser("chrome", { chromiumOptions: { gl: "swangle" } });
const composition = await selectComposition({ serveUrl, id: compId, puppeteerInstance: browser, chromiumOptions: { gl: "swangle" } });
for (const f of frames) {
  const out = path.join(outDir, `${compId}-${String(f).padStart(4, "0")}.png`);
  const t0 = Date.now();
  await renderStill({ serveUrl, composition, frame: Number(f), output: out, scale, puppeteerInstance: browser, chromiumOptions: { gl: "swangle" }, imageFormat: "png" });
  console.log("wrote", out, ((Date.now() - t0) / 1000).toFixed(1) + "s");
}
await browser.close({ silent: true });
