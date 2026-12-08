// Usage: node tools/shot.mjs [--lowres] [--q=low] [--prefix=stills/qc_] t1 t2 ...
// Loads no-reflection.html?render=1 in headless Chromium and saves full-post PNG stills at the given times.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './serve.mjs';

const args = process.argv.slice(2);
const flags = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; }));
const times = args.filter(a => !a.startsWith('--')).map(Number);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { srv, port } = await serve(root);
const lowres = !!flags.lowres;
const W = lowres ? 960 : 1920, H = lowres ? 540 : 1080;
const browser = await puppeteer.launch({ executablePath: '/opt/pw-browsers/chromium', headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${W},${H}`] });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
page.on('console', m => { const t = m.text(); if (!/GPU stall|Automatic fallback|WebGL-/.test(t)) console.log('[page]', t.slice(0, 400)); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
const q = `render=1${lowres ? '&lowres=1' : ''}${flags.q ? '&q=' + flags.q : ''}`;
const t0 = Date.now();
await page.goto(`http://127.0.0.1:${port}/no-reflection.html?${q}`);
await page.waitForFunction('window.__ready || window.__error', { timeout: 0, polling: 500 });
const err = await page.evaluate(() => window.__error);
if (err) { console.log('INIT ERROR', err); process.exit(1); }
console.log(`ready in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const prefix = flags.prefix || 'stills/test_';
fs.mkdirSync(path.dirname(path.join(root, prefix + 'x')), { recursive: true });
for (const t of times) {
  const n = Math.round(t * 30);
  const s = Date.now();
  const url = await page.evaluate((n) => window.captureFrame(n), n);
  const file = path.join(root, `${prefix}${String(t).replace('.', '_')}.png`);
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
  console.log(`T=${t} -> ${path.relative(root, file)} (${((Date.now() - s) / 1000).toFixed(2)} s)`);
}
if (flags.eval) console.log(await page.evaluate(flags.eval));
await browser.close(); srv.close();
