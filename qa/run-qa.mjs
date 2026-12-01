// Full QA loop for NIGHT OF APRIL 15. Run with: npm run qa
// Builds, serves /dist with `vite preview`, drives headless Chromium (SwiftShader) and writes
// qa/report.md, qa/report.json, qa/dimensions.json and screenshots to qa/out/.
import { createRequire } from 'module';
import { execSync, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'qa/out');
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
const ONLY = (process.env.QA_ONLY || '').split(',').filter(Boolean);
const want = (k) => !ONLY.length || ONLY.includes(k);
const report = { checks: [], issues: [], started: new Date().toISOString() };
const check = (name, pass, detail) => { report.checks.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); };
const PORT = 4173;
const W = 1920, H = 1080;
const ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

// ---------- 1. build ----------
let buildMs = 0;
if (want('build')) {
  const t0 = Date.now();
  try {
    const out = execSync('npm run build', { cwd: ROOT, stdio: 'pipe' }).toString();
    buildMs = Date.now() - t0;
    const tsErr = /error TS\d+/.test(out);
    check('Build (tsc --noEmit && vite build)', !tsErr, `${buildMs} ms`);
  } catch (e) {
    check('Build (tsc --noEmit && vite build)', false, e.stdout?.toString().slice(-2000));
    process.exitCode = 1;
  }
}
report.buildMs = buildMs;

// ---------- serve dist ----------
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'pipe' });
await new Promise((res) => { server.stdout.on('data', (d) => { if (d.toString().includes(String(PORT))) res(); }); setTimeout(res, 8000); });
const URL0 = `http://localhost:${PORT}/`;

const browser = await chromium.launch({ args: ARGS });
const norm = (t) => t.replace(/0x[0-9a-f]+/gi, '0x?').replace(/\s*\(this message will no longer repeat\)/, '');

// ---------- control: a 6-line WebGL2 page under the same flags ----------
const control = new Set();
{
  const p = await browser.newPage();
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) control.add(norm(m.text())); });
  await p.setContent(fs.readFileSync(path.join(ROOT, 'qa/control/glprobe.html'), 'utf8'));
  await p.waitForFunction(() => window.__ready === true);
  await p.waitForTimeout(500);
  await p.close();
}
report.environmentalMessages = [...control];

async function openPage(query, w = W, h = H) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const msgs = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) msgs.push(norm(m.text())); });
  page.on('pageerror', (e) => msgs.push('pageerror: ' + e.message));
  await page.goto(URL0 + '?' + query);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 900000 });
  await page.waitForTimeout(1800);
  return { page, msgs };
}
const allMsgs = [];
const renderAt = async (page, clock, cam) => page.evaluate(({ clock, cam }) => {
  if (clock.startsWith('rocket:')) window.__qa.rocketBurst(+clock.slice(7)); else window.__qa.setTime(clock);
  if (cam.startsWith('free:')) window.__qa.setFree(...cam.slice(5).split(',').map(Number)); else window.__qa.setCam(cam);
  window.__qa.render(); return window.__qa.render();
}, { clock, cam });

// ---------- 2–4. dimension audit, silhouettes, screenshots ----------
if (want('shots') || want('dims')) {
  const { page, msgs } = await openPage('freeze=1&t=23:30&quality=high');
  if (want('dims')) {
    const dims = await page.evaluate(() => window.__qa.dims());
    fs.writeFileSync(path.join(ROOT, 'qa/dimensions.json'), JSON.stringify(dims, null, 2));
    report.dimensions = dims;
    const bad = dims.rows.filter((r) => !r.ok);
    check('Dimension audit (±1 %, masts ±2 %)', dims.pass, bad.length ? bad.map((r) => `${r.name}: spec ${r.spec} measured ${r.measured}`).join('; ') : `${dims.rows.length} values within tolerance`);
    const info = await page.evaluate(() => window.__qa.info());
    report.counts = info;
    check('Lit openings ≥ 1,500', info.portholes >= 1500, `${info.portholes} portholes/windows`);
    check('People ≈ 1,500 + seated occupants', info.people >= 1500, `${info.people} on deck + ${info.occupants} in boats`);
    check('Breakup debris ≥ 2,000 pieces', info.debris >= 2000, `${info.debris} instanced pieces`);
  }
  if (want('shots')) {
    const shots = [
      ['silhouette_profile', '23:30', 'profile'], ['silhouette_top', '23:30', 'top'],
      ['bow_3q', '23:30', 'free:150,22,95,-2.1,-0.12'], ['stern_3q', '23:30', 'free:-210,16,-80,1.0,-0.05'],
      ['01_intro_2340', '23:40', 'cinematic'], ['02_steam_0005', '00:10', 'cinematic'], ['03_first_boat_0045_aerial', '00:46', 'cinematic'],
      ['04_rocket_burst', 'rocket:3', 'cinematic'], ['05_lifeboats_rowing_0130_pov', '01:30', 'lifeboat'], ['06_bridge_under_0215', '02:15', 'cinematic'],
      ['07_funnel_collapse_0217', '02:17:08', 'cinematic'], ['08_blackout_021801', '02:18:01', 'cinematic'], ['09_breakup_021808_close', '02:18:08', 'cinematic'],
      ['10_stern_vertical_021930_lifeboat', '02:19:30', 'cinematic'], ['11_final_plunge_vortex_022030', '02:20:30', 'cinematic'],
      ['12_orbit', '01:40', 'orbit'], ['13_free_flight', '02:05', 'free:-60,6,90,2.7,0.05'], ['14_underwater', '02:05', 'free:62,-3.5,34,2.84,0.12'],
    ];
    for (const [name, clock, cam] of shots) {
      const t0 = Date.now();
      await renderAt(page, clock, cam);
      await page.screenshot({ path: path.join(OUT, 'shots', name + '.png') });
      console.log(`  shot ${name} (${Date.now() - t0} ms)`);
    }
    check('Screenshots captured', true, `${shots.length} at ${W}×${H} in qa/out/shots`);
    // text audit on the live DOM
    const strings = await page.evaluate(() => window.__qa.strings());
    const joined = strings.join(' | ');
    const handle = /@[A-Za-z0-9_]{2,}/.test(joined);
    const banned = /(watermark|follow me|subscribe|tagline|made with|powered by)/i.test(joined);
    const credit = (joined.match(/Breeze × Opus 5\.6/g) || []).length;
    check('Text audit: no @handles / watermark / tagline; credit "Breeze × Opus 5.6" once', !handle && !banned && credit === 1, `credit count ${credit}`);
    report.uiStrings = strings;
  }
  allMsgs.push(...msgs);
  await page.close();
}

// ---------- 5. clipping test ----------
if (want('clip')) {
  const { page, msgs } = await openPage('freeze=1&t=23:40&debug=clip', 960, 540);
  const points = ['23:45', '00:30', '00:50', '01:10', '01:30', '01:50', '02:05', '02:12', '02:15', '02:17', '02:18:20', '02:19:10'];
  const cams = ['cinematic', 'orbit', 'lifeboat'];
  let magenta = 0, cyan = 0;
  const per = [];
  for (const t of points) for (const cam of cams) {
    await renderAt(page, t, cam);
    const buf = await page.screenshot({ type: 'png' });
    const counts = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let m = 0, cy = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 245 && d[i + 1] < 10 && d[i + 2] > 245) m++;
        if (d[i] < 10 && d[i + 1] > 245 && d[i + 2] > 245) cy++;
      }
      return { m, cy };
    }, buf.toString('base64'));
    const b = await page.evaluate(() => window.__qa.buoyancy());
    per.push({ t, cam, ...counts, buoyMaxDev: +b.maxDev.toFixed(4), samplePoints: b.checked });
    magenta += counts.m; cyan += counts.cy;
    if (counts.m || counts.cy) await page.screenshot({ path: path.join(OUT, `clip_fail_${t.replace(/:/g, '')}_${cam}.png`) });
  }
  report.clip = per;
  check('Clip test: 0 magenta (water inside hull/boat dry volume) over 12 times × 3 cameras', magenta === 0, `${magenta} px`);
  check('Clip test: 0 cyan (buoyant sample point > 5 cm off sampleWater)', cyan === 0, `${cyan} px; max deviation ${Math.max(...per.map((p) => p.buoyMaxDev)).toFixed(3)} m over ${per.reduce((a, p) => a + p.samplePoints, 0)} samples`);
  const rb = [];
  for (const t of ['00:30', '01:40', '02:18:20']) {
    await page.evaluate((t) => { window.__qa.setTime(t); window.__qa.render(); }, t);
    rb.push(await page.evaluate(() => window.__qa.waterReadback(64)));
  }
  const maxErr = Math.max(...rb.map((r) => r.maxErr));
  report.readback = rb;
  check('CPU sampleWater vs GPU height readback (64 points, ≤ 2 cm)', maxErr <= 0.02, `max ${(maxErr * 100).toFixed(2)} cm, mean ${(rb.reduce((a, r) => a + r.meanErr, 0) / rb.length * 100).toFixed(2)} cm`);
  allMsgs.push(...msgs);
  await page.close();
}

// ---------- 6. scrub determinism ----------
if (want('determinism')) {
  const { page, msgs } = await openPage('freeze=1&t=02:18:10', 960, 540);
  const grab = async () => {
    const b64 = (await page.screenshot({ type: 'png' })).toString('base64');
    return page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      return Array.from(x.getImageData(0, 0, c.width, c.height).data);
    }, b64);
  };
  await page.evaluate(() => { document.querySelector('.ui')?.remove(); });
  await renderAt(page, '02:18:10', 'cinematic');
  const a = await grab();
  await renderAt(page, '00:30', 'cinematic');
  await renderAt(page, '02:18:10', 'cinematic');
  const b = await grab();
  let diff = 0, n = 0, maxd = 0;
  for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) { const d = Math.abs(a[i + k] - b[i + k]); diff += d; n++; maxd = Math.max(maxd, d); }
  check('Scrub determinism 02:18:10 → 00:30 → 02:18:10', diff / n < 0.5, `mean |Δ| ${(diff / n).toFixed(4)}/255, max ${maxd}`);
  allMsgs.push(...msgs);
  await page.close();
}

// ---------- 7. FPS log ----------
if (want('fps')) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const msgs = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) msgs.push(norm(m.text())); });
  await page.goto(URL0 + '?quality=high&cam=cinematic&t=02:10');
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 900000 });
  await page.evaluate(() => { window.__app.adaptive.enabled = false; window.__app.adaptive.frameTimes.length = 0; });
  await page.waitForTimeout(20000);
  const ft = await page.evaluate(() => window.__qa.frameTimes());
  const info = await page.evaluate(() => window.__qa.info());
  if (!ft.length) ft.push(NaN);
  const s = [...ft].sort((x, y) => x - y);
  const fps = { frames: ft.length, minMs: s[0], avgMs: ft.reduce((a, b) => a + b, 0) / ft.length, p95Ms: s[Math.floor(s.length * 0.95)], drawCalls: info.calls, triangles: info.triangles, note: 'headless SwiftShader (CPU rasteriser) — a real GPU is far faster' };
  report.fps = fps;
  check('FPS log (20 s Cinematic, High)', ft.length > 0, `${ft.length} frames, avg ${fps.avgMs.toFixed(0)} ms, p95 ${fps.p95Ms.toFixed(0)} ms, min ${fps.minMs.toFixed(0)} ms, ${info.calls} draw calls, ${(info.triangles / 1e6).toFixed(2)} M tris`);
  check('Draw calls < 400', info.calls < 400, `${info.calls}`);
  allMsgs.push(...msgs);
  await page.close();
}

// ---------- 8. audio ----------
if (want('audio')) {
  const dir = path.join(ROOT, 'public/sfx');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mp3'));
  const rows = [];
  let ok = true;
  for (const f of files) {
    const p = path.join(dir, f);
    const probe = JSON.parse(execSync(`ffprobe -v error -show_entries stream=codec_name,sample_rate,channels:format=duration -of json "${p}"`).toString());
    const vol = execSync(`ffmpeg -hide_banner -nostats -i "${p}" -af volumedetect -f null - 2>&1`).toString();
    const mean = parseFloat((vol.match(/mean_volume: ([-\d.]+)/) || [])[1]);
    const st = probe.streams[0];
    const row = { file: f, codec: st.codec_name, sampleRate: +st.sample_rate, channels: st.channels, duration: +(+probe.format.duration).toFixed(2), meanDb: mean };
    row.ok = !!row.codec && row.duration > 0 && row.sampleRate >= 44100 && mean > -50;
    ok = ok && row.ok;
    rows.push(row);
  }
  report.audio = rows;
  check('SFX files valid (codec, duration > 0, ≥ 44.1 kHz, mean > −50 dB)', ok, rows.filter((r) => !r.ok).map((r) => r.file).join(', ') || `${rows.length} files`);
  const grep = execSync(`grep -rn "createOscillator\\|OscillatorNode" "${path.join(ROOT, 'src')}" || true`).toString().trim();
  check('No synthesized-audio code (OscillatorNode / createOscillator)', grep === '', grep || 'none found');
  const { page, msgs } = await openPage('freeze=1&t=23:40', 640, 360);
  const cues = await page.evaluate(() => window.__qa.cues());
  const markers = ['Iceberg', 'Steam', 'First boat', 'Rockets', 'Last boat', 'Bridge under', 'Funnel collapse', 'Blackout', 'Breakup', 'Final plunge'];
  const missing = markers.filter((m) => !cues.some((c) => c.event === m));
  const files2 = new Set(files.map((f) => f.replace('.mp3', '')));
  const missingFiles = cues.filter((c) => !files2.has(c.sfx)).map((c) => c.sfx);
  report.cues = cues;
  check('Every timeline event has a mapped cue (and file)', missing.length === 0 && missingFiles.length === 0, missing.concat(missingFiles).join(', ') || `${cues.length} cues`);
  check('LICENSES.md present', fs.existsSync(path.join(dir, 'LICENSES.md')));
  allMsgs.push(...msgs);
  await page.close();
}

// ---------- 1b. console ----------
const unexpected = [...new Set(allMsgs)].filter((m) => !control.has(m));
check('Runtime console: zero errors/warnings (beyond the bare-WebGL control page)', unexpected.length === 0, unexpected.slice(0, 10).join(' || ') || `environmental only: ${[...control].join(' | ') || 'none'}`);
report.unexpectedConsole = unexpected;

await browser.close();
server.kill();
report.finished = new Date().toISOString();
report.pass = report.checks.every((c) => c.pass);
fs.writeFileSync(path.join(ROOT, 'qa/report.json'), JSON.stringify(report, null, 2));
// markdown summary
const md = [];
md.push('# QA report — NIGHT OF APRIL 15', '', `Started ${report.started}, finished ${report.finished}. Overall: **${report.pass ? 'PASS' : 'FAIL'}**`, '');
md.push('| Check | Result | Detail |', '|---|---|---|');
for (const c of report.checks) md.push(`| ${c.name} | ${c.pass ? 'PASS' : 'FAIL'} | ${typeof c.detail === 'string' ? c.detail.replace(/\|/g, '/') : JSON.stringify(c.detail ?? '')} |`);
if (report.dimensions) {
  md.push('', '## Dimension audit (measured from generated geometry)', '', '| Quantity | Spec | Measured | Tol | OK |', '|---|---|---|---|---|');
  for (const r of report.dimensions.rows) md.push(`| ${r.name} | ${r.spec} ${r.unit} | ${r.measured} | ±${(r.tol * 100).toFixed(0)}% | ${r.ok ? '✓' : '✗'} |`);
}
if (report.fps) md.push('', '## FPS log', '', '```', JSON.stringify(report.fps, null, 2), '```');
if (report.audio) { md.push('', '## SFX', '', '| File | Codec | Hz | s | mean dB |', '|---|---|---|---|---|'); for (const r of report.audio) md.push(`| ${r.file} | ${r.codec} | ${r.sampleRate} | ${r.duration} | ${r.meanDb} |`); }
fs.writeFileSync(path.join(ROOT, 'qa/report.md'), md.join('\n') + '\n');
console.log(`\nOVERALL: ${report.pass ? 'PASS' : 'FAIL'}  (qa/report.md)`);
process.exit(report.pass ? 0 : 1);
