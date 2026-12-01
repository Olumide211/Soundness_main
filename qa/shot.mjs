// Usage: node qa/shot.mjs "<query>" out.png [w h]
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [,, query = '', out = 'qa/out/shot.png', w = '1920', h = '1080'] = process.argv;
const port = process.env.PORT || 5173;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
const t0 = Date.now();
await page.goto(`http://localhost:${port}/?${query}`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 600000 });
await page.waitForTimeout(500);
await page.screenshot({ path: out });
console.log('time', Date.now() - t0, 'ms');
console.log(logs.slice(0, 30).join('\n'));
await browser.close();
