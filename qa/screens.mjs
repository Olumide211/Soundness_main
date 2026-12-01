// Batch screenshots in one session: node qa/screens.mjs out_dir "label|clock|cam[|extraQuery]" ...
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [,, outDir, ...specs] = process.argv;
const W = +(process.env.W || 1920), H = +(process.env.H || 1080);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const logs = [];
const groups = {};
for (const s of specs) { const [label, clock, cam, q = ''] = s.split('|'); (groups[q] ||= []).push({ label, clock, cam }); }
for (const [q, list] of Object.entries(groups)) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(m.type() + ': ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await page.goto(`http://localhost:${process.env.PORT || 5173}/?freeze=1&t=${list[0].clock.startsWith('rocket') ? '01:00' : list[0].clock}${q ? '&' + q : ''}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 600000 });
  await page.waitForTimeout(1800);
  for (const it of list) {
    const t0 = Date.now();
    await page.evaluate(({ clock, cam }) => {
      if (clock.startsWith('rocket:')) window.__qa.rocketBurst(+clock.slice(7)); else window.__qa.setTime(clock);
      if (cam.startsWith('free:')) { const a = cam.slice(5).split(',').map(Number); window.__qa.setFree(...a); }
      else window.__qa.setCam(cam);
      window.__qa.render(); window.__qa.render();
    }, it);
    await page.screenshot({ path: `${outDir}/${it.label}.png` });
    console.log(it.label, it.clock, it.cam, (Date.now() - t0) + 'ms');
  }
  await page.close();
}
console.log('LOGS:\n' + [...new Set(logs)].join('\n'));
await browser.close();
