// Bundle once, then render a list of stills reusing one browser.
// usage: node scripts/stills.mjs outDir frame1 frame2 ...
import {bundle} from '@remotion/bundler';
import {renderStill, selectComposition, openBrowser} from '@remotion/renderer';
import path from 'node:path';

const [outDir, ...frames] = process.argv.slice(2);
const entry = path.resolve('src/index.ts');
const serveUrl = await bundle({entryPoint: entry});
const browser = await openBrowser('chrome', {
  browserExecutable: '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell',
  chromiumOptions: {gl: 'angle'},
});
const composition = await selectComposition({serveUrl, id: 'EventHorizon', puppeteerInstance: browser, chromiumOptions: {gl: 'angle'}});
for (const f of frames) {
  const t0 = Date.now();
  await renderStill({
    composition, serveUrl, frame: Number(f), output: path.join(outDir, `f${f}.png`),
    puppeteerInstance: browser, chromiumOptions: {gl: 'angle'}, timeoutInMilliseconds: 900000,
    onBrowserLog: (l) => { if (l.type === 'error' || /error/i.test(l.text)) console.log('[browser]', l.text.slice(0, 400)); },
  });
  console.log(`frame ${f} ${(Date.now() - t0) / 1000}s`);
}
await browser.close({silent: true});
