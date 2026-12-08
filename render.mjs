// NO REFLECTION — deterministic offline renderer.
//
//   node render.mjs                      full render: frames/00000.png … 01799.png, then render/video_only.mp4
//                                        (+ render/no-reflection.mp4 when audio/mix.wav exists)
//   node render.mjs --from=240 --to=390  render a frame range only (resumable: existing frames are skipped)
//   node render.mjs --lowres --out=frames_test --from=240 --to=390 --mp4=render/motion_test.mp4
//   node render.mjs --encode-only        only run ffmpeg on the existing frames
//   node render.mjs --workers=2          several headless browsers, frames interleaved
//
// The page (no-reflection.html?render=1) never reads a clock: frame n is a pure function of T = n / 30.
// Chromium is launched with its normal GL first; if WebGL2 is not available there, it falls back to SwiftShader.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { serve } from './tools/serve.mjs';

const FPS = 30, TOTAL = 1800;
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const root = path.dirname(new URL(import.meta.url).pathname);
const lowres = !!args.lowres;
const W = lowres ? 960 : 1920, H = lowres ? 540 : 1080;
const outDir = path.join(root, args.out || 'frames');
const from = +(args.from ?? 0), to = Math.min(TOTAL, +(args.to ?? TOTAL));
const workers = Math.max(1, +(args.workers ?? 1));
const EXEC = process.env.CHROME_PATH || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const frameFile = (n) => path.join(outDir, String(n).padStart(5, '0') + '.png');

function validPng(f) {
  try {
    const st = fs.statSync(f); if (st.size < 1000) return false;
    const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(12); fs.readSync(fd, b, 0, 12, st.size - 12); fs.closeSync(fd);
    return b.includes(Buffer.from('IEND'));
  } catch { return false; }
}

const GPU_ARGS = ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`];
const SWIFT_ARGS = ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${W},${H}`];

async function probeGL(browser) {
  const p = await browser.newPage();
  const info = await p.evaluate(() => {
    const c = document.createElement('canvas'); const gl = c.getContext('webgl2');
    if (!gl) return null; const e = gl.getExtension('WEBGL_debug_renderer_info');
    return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  }).catch(() => null);
  await p.close(); return info;
}

async function launch() {
  let browser = null, gl = null;
  if (!args.swiftshader) {
    try { browser = await puppeteer.launch({ executablePath: EXEC, headless: true, args: GPU_ARGS }); gl = await probeGL(browser); }
    catch (e) { gl = null; }
    if (!gl) { if (browser) await browser.close().catch(() => {}); browser = null; }
  }
  if (!browser) {
    browser = await puppeteer.launch({ executablePath: EXEC, headless: true, args: SWIFT_ARGS, protocolTimeout: 0 });
    gl = await probeGL(browser);
  }
  return { browser, gl };
}

async function openPage(browser, port) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  page.on('console', m => { const t = m.text(); if (/error/i.test(t) && !/favicon|GPU stall/.test(t)) console.log('[page]', t.slice(0, 300)); });
  await page.goto(`http://127.0.0.1:${port}/no-reflection.html?render=1${lowres ? '&lowres=1' : ''}`, { timeout: 0 });
  await page.waitForFunction('window.__ready || window.__error', { timeout: 0, polling: 500 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error('page init failed: ' + err);
  return page;
}

async function worker(id, frames, port, stats) {
  let attempt = 0;
  while (frames.length) {
    let browser;
    try {
      const L = await launch(); browser = L.browser;
      console.log(`[w${id}] WebGL: ${L.gl}`);
      const t0 = Date.now(); const page = await openPage(browser, port);
      console.log(`[w${id}] page ready in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      while (frames.length) {
        const n = frames[0]; const s = Date.now();
        const url = await page.evaluate((n) => window.captureFrame(n), n);
        const tmp = frameFile(n) + '.tmp';
        fs.writeFileSync(tmp, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
        fs.renameSync(tmp, frameFile(n));
        frames.shift(); stats.done++; attempt = 0;
        const dt = (Date.now() - s) / 1000; stats.time += dt;
        if (stats.done % 10 === 0 || frames.length === 0) {
          const el = (Date.now() - stats.start) / 1000, rate = stats.done / el;
          console.log(`[w${id}] frame ${n} (T=${(n / FPS).toFixed(2)}) ${dt.toFixed(1)} s | ${stats.done}/${stats.total} | eta ${((stats.total - stats.done) / rate / 60).toFixed(1)} min`);
        }
      }
      await browser.close();
    } catch (e) {
      console.log(`[w${id}] error: ${e.message} — restarting browser`);
      if (browser) await browser.close().catch(() => {});
      if (++attempt > 5) throw e;
    }
  }
}

function ffmpeg(a) {
  console.log('ffmpeg', a.join(' '));
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg failed');
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  if (!args['encode-only']) {
    const todo = []; for (let n = from; n < to; n++) if (!validPng(frameFile(n))) todo.push(n);
    console.log(`${to - from} frames requested, ${todo.length} to render (${W}x${H}) -> ${path.relative(root, outDir)}/`);
    if (todo.length) {
      const { srv, port } = await serve(root);
      const stats = { done: 0, total: todo.length, time: 0, start: Date.now() };
      const parts = Array.from({ length: workers }, (_, k) => todo.filter((_, i) => i % workers === k));
      await Promise.all(parts.map((f, k) => worker(k, f, port, stats)));
      srv.close();
      console.log(`rendered ${stats.done} frames in ${((Date.now() - stats.start) / 60000).toFixed(1)} min`);
    }
  }
  if (args.noencode) return;
  // encode
  const first = from, count = to - from;
  for (let n = first; n < to; n++) if (!validPng(frameFile(n))) throw new Error('missing frame ' + n);
  fs.mkdirSync(path.join(root, 'render'), { recursive: true });
  const vid = path.join(root, args.mp4 || 'render/video_only.mp4');
  ffmpeg(['-framerate', String(FPS), '-start_number', String(first), '-i', path.join(outDir, '%05d.png'), '-frames:v', String(count),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', vid]);
  const mix = path.join(root, 'audio/mix.wav');
  if (!args.mp4 && from === 0 && to === TOTAL && fs.existsSync(mix)) {
    const fin = path.join(root, 'render/no-reflection.mp4');
    ffmpeg(['-i', vid, '-i', mix, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
      '-t', '60', '-movflags', '+faststart', fin]);
    console.log('wrote', path.relative(root, fin));
  }
  console.log('wrote', path.relative(root, vid));
}
main().catch(e => { console.error(e); process.exit(1); });
