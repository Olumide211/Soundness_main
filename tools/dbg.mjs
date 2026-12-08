// Usage: node tools/dbg.mjs script.js  -- the script runs in node with `page` and helper `cap(name, n)`
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './serve.mjs';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { srv, port } = await serve(root);
const lowres = !process.argv.includes('--full');
const W = lowres ? 960 : 1920, H = lowres ? 540 : 1080;
const browser = await puppeteer.launch({ executablePath: '/opt/pw-browsers/chromium', headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
page.on('console', m => { const t = m.text(); if (!/GPU stall|Automatic fallback|willReadFrequently/.test(t)) console.log('[page]', t.slice(0, 600)); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
page.on('requestfailed', r => console.log('[reqfail]', r.url()));
page.on('response', r => { if (r.status() >= 400) console.log('[404]', r.url()); });
await page.goto(`http://127.0.0.1:${port}/no-reflection.html?render=1${lowres ? '&lowres=1' : ''}`);
await page.waitForFunction('window.__ready || window.__error', { timeout: 0, polling: 500 });
const err = await page.evaluate(() => window.__error); if (err) { console.log('INIT ERROR', err); process.exit(1); }
fs.mkdirSync(path.join(root, 'stills/dbg'), { recursive: true });
const cap = async (name, n, pre) => {
  const url = await page.evaluate(async (n, pre) => { if (pre) await (0, eval)(pre); return window.captureFrame(n); }, n, pre || '');
  fs.writeFileSync(path.join(root, `stills/dbg/${name}.png`), Buffer.from(url.split(',')[1], 'base64')); console.log('saved', name);
};
const ev = (js) => page.evaluate(js);
const script = fs.readFileSync(process.argv[2], 'utf8');
await (new Function('cap', 'ev', 'page', `return (async () => { ${script} })()`))(cap, ev, page);
await browser.close(); srv.close();
