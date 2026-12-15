#!/usr/bin/env node
// Screenshots for the user guide (docs/GUIDE.md), taken from the demo mode
// of the built app, so they can be made again after every UI change:
//
//   npm run build
//   NODE_PATH=$(npm root -g) node tools/screenshots.mjs [--lang pl|en] [--out dir]
//
// Polish shots go to docs/img (docs/GUIDE.md), English to docs/img/en
// (docs/GUIDE.en.md).
//
// The demo device is deterministic (seeded noise); only clock times differ.
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const lang = opt('--lang', 'pl');
const out = resolve(opt('--out', lang === 'pl' ? 'docs/img' : `docs/img/${lang}`));
mkdirSync(out, { recursive: true });

const dist = resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer((req, res) => {
  const path = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = path.endsWith('/') ? join(path, 'index.html') : path;
  if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
await page.addInitScript((l) => localStorage.setItem('ad5940app.lang', l), lang);
const shot = async (name, target) => {
  const el = typeof target === 'string' ? page.locator(target).first() : target;
  await (el ? el.screenshot({ path: `${out}/${name}.png` }) : page.screenshot({ path: `${out}/${name}.png` }));
  console.log(`${name}.png`);
};
const run = async () => {
  await page.click('.tech-actions .btn-primary');
  await page.waitForSelector('.run-status.run-ok', { timeout: 60000 });
};

try {
  await page.goto(url);
  await shot('01-start');
  await page.click('#demo-btn');
  await page.waitForSelector('.conn-connected');
  await page.selectOption('#demo-speed', '100');
  await shot('02-topbar', '.topbar');

  await page.click('.tab:text-is("CV")');
  await run();
  await shot('03-cv');
  await shot('04-form', '.tech-panel');

  await page.fill('#f-cv-E_v1_mV', '1500');
  await shot('05-invalid', '.tech-panel');
  await page.click('.tech-actions .btn-ghost');

  await page.fill('#f-cv-E_v1_mV', '300');
  await page.fill('#f-cv-E_v2_mV', '-300');
  await run();
  await page.locator('.data-row .data-show').last().check();
  await shot('06-compare', '.plot-panel');
  await shot('07-data', '.data-panel');

  await page.selectOption('#sim-cell', 'randles');
  await page.waitForSelector('.log-row:has-text("randles")');
  await page.click('.tab:text-is("EIS")');
  await run();
  await shot('08-eis', '.plot-panel');
  await shot('09-device', '.dev-panel');

  await page.click('#cal-get');
  await page.waitForSelector('.cal-table tbody tr >> nth=25');
  await shot('10-calibration', page.locator('.svc').nth(0));
  await page.click('.svc summary >> nth=0'); // close the calibration
  await page.click('.svc summary >> nth=2'); // Firmware
  await page.waitForSelector('#fw-download');
  await shot('11-firmware', page.locator('.svc').nth(2));
  await shot('12-log', '.log-panel');

  await page.fill('#interest-note', lang === 'pl' ? 'dydaktyka, czujniki glukozy' : 'teaching, glucose sensors');
  await shot('14-about', '.about-panel');

  await page.click('#licenses-link');
  await page.click('#lic-adi');
  await page.waitForFunction(() => /Analog Devices/.test(document.querySelector('#lic-text')?.textContent ?? ''));
  await shot('13-licenses', 'dialog.lic-dialog');
} finally {
  await browser.close();
  server.close();
}
