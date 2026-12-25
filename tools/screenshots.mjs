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
import { sampleCv, sampleDpv } from './sample-peaks.mjs';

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
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
// Only on the first load: later loads keep what the steps chose.
await page.addInitScript((l) => {
  if (sessionStorage.getItem('shots')) return;
  sessionStorage.setItem('shots', '1');
  localStorage.clear();
  localStorage.setItem('ad5940app.lang', l);
  localStorage.setItem('ad5940app.theme', 'light');
}, lang);
const shot = async (name, target) => {
  const el = typeof target === 'string' ? page.locator(target).first() : target;
  await (el ? el.screenshot({ path: `${out}/${name}.png` }) : page.screenshot({ path: `${out}/${name}.png` }));
  console.log(`${name}.png`);
};
const settingsDo = async (sel) => {
  if (!(await page.isVisible('#settings'))) await page.click('#settings-btn');
  await page.click(sel);
  if (await page.isVisible('#settings')) await page.keyboard.press('Escape');
};
const run = async () => {
  await page.click('#tech-start');
  await page.waitForSelector('.tech-foot .run-status.run-ok', { timeout: 60000 });
  await page.waitForTimeout(200);
};
const pick = async (tech) => {
  if (await page.isVisible('#tech-change')) await page.click('#tech-change');
  await page.click(`.tcard[data-tech="${tech}"]`);
};

try {
  // First visit: the guide over the empty page.
  await page.goto(url);
  await page.waitForSelector('dialog#guide[open]');
  await shot('01-start');
  await page.click('#guide-next');
  await shot('02-guide-electrodes', 'dialog#guide');
  await page.click('#guide-skip');
  await shot('15-cards', '.tech-panel');

  await page.click('#demo-btn');
  await page.waitForSelector('.conn-connected');
  // Demo speed 100× (advanced interface → Device), then back to simple.
  await settingsDo('#mode-advanced');
  await page.click('#tab-device');
  await page.selectOption('#demo-speed', '100');
  await settingsDo('#mode-simple');
  await shot('02-topbar', '.topbar');

  // The dummy cell test from the ready settings.
  await page.selectOption('#preset', 'test-r10k');
  await run();
  await shot('03-cv');
  await shot('04-form', '.tech-panel');

  await page.fill('#f-cv-E_v1_mV', '1500');
  await shot('05-invalid', '.tech-panel');
  await page.click('#tech-reset');

  await page.fill('#f-cv-E_v1_mV', '300');
  await page.fill('#f-cv-E_v2_mV', '-300');
  await run();
  await page.locator('.data-row .data-show').last().check();
  await shot('06-compare', '.plot-panel');
  await shot('07-data', '.side-panel');

  await page.selectOption('#preset', 'test-randles');
  await page.waitForFunction(() => document.querySelector('#sim-cell')?.value === 'randles');
  await run();
  await shot('08-eis', '.plot-panel');
  // Circuit fit (A9): the choice, then the values and the curve.
  await shot('20-circuits', '#analysis');
  await page.click('#an-fit');
  await page.waitForSelector('#an-values');
  await page.waitForTimeout(200);
  await shot('21-eis-fit');

  // EIS at OCP: OCP for 10 s, then EIS at its mean.
  await page.selectOption('#preset', 'eis-ocp');
  await page.click('#tech-start');
  await page.waitForSelector('.seq-step:not([hidden])');
  await page.waitForTimeout(300);
  await shot('17-eis-ocp', '.tech-panel');
  await page.waitForFunction(() => !document.querySelector('.seq-step:not([hidden])') && document.querySelector('.tech-foot .run-status.run-ok'), null, { timeout: 60000 });

  await page.click('#settings-btn');
  await shot('16-settings');
  await page.keyboard.press('Escape');

  await settingsDo('#theme-dark');
  await page.waitForTimeout(300);
  await shot('18-dark');
  await settingsDo('#theme-light');

  // Peaks and the calibration line (A10), on simulated files: the demo cells have no peaks.
  await page.setInputFiles('#data-file', sampleCv());
  await page.click('#pk-find');
  await page.waitForSelector('[data-pair="ratio"]');
  await page.waitForTimeout(200);
  await shot('22-peaks');
  await page.click('[data-fix="1"]');
  await page.waitForTimeout(200);
  await shot('23-peak-bounds');
  await page.click('#pk-done');
  await page.locator('.data-row.shown .btn-ghost').click();
  const sampleName = lang === 'pl' ? 'Próbka (sim)' : 'Sample (sim)';
  const levels = [2, 5, 10, 20, 50];
  await page.setInputFiles('#data-file', [...levels.map((c) => sampleDpv(c)), sampleDpv(15, sampleName, 5)]);
  await page.waitForFunction((n) => document.querySelector('#pk-pick')?.selectedOptions[0]?.textContent === n, sampleName);
  await page.click('#pk-cal summary');
  for (const [i, c] of levels.entries()) {
    await page.locator('#pk-std input').nth(i).fill(String(c));
    await page.keyboard.press('Tab');
    await page.waitForFunction((k) => /\d/.test(document.querySelectorAll('#pk-std tr')[k + 1].lastChild.textContent), i);
  }
  await page.click('#pk-find');
  await page.waitForSelector('[data-cal="unknown"]');
  // The whole panel at once.
  await page.setViewportSize({ width: 1440, height: 1500 });
  await page.waitForTimeout(300);
  await shot('24-calibration', '#pk-cal');
  await page.setViewportSize({ width: 1440, height: 900 });
  while (await page.locator('.data-row.shown').count()) await page.locator('.data-row.shown .btn-ghost').first().click();

  // Advanced interface: device, calibration, firmware, log.
  await settingsDo('#mode-advanced');
  await page.waitForTimeout(300);
  await shot('19-advanced');
  await page.click('#tab-device');
  await page.click('.dev-panel .panel-head button:nth-of-type(3)');
  await page.waitForSelector('.st-summary .verdict-pass');
  await shot('09-device', '.side-panel');
  await page.click('#tab-service');
  await page.click('#cal-get');
  await page.waitForSelector('.cal-table tbody tr >> nth=25');
  await shot('10-calibration', page.locator('.svc').nth(0));
  await page.click('.svc summary >> nth=0'); // close the calibration
  await page.click('.svc summary >> nth=2'); // Firmware
  await page.waitForSelector('#fw-download');
  await shot('11-firmware', page.locator('.svc').nth(2));
  await page.click('#tab-log');
  await shot('12-log', '.side-panel');
  await settingsDo('#mode-simple');

  await settingsDo('#set-about');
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
