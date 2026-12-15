#!/usr/bin/env node
// Browser smoke test of the demo mode (A6): the built app (dist/) in Chromium
// with the Web Serial API removed, as in a browser without it. Opened with
// ?demo, the app connects the built-in demo device by itself.
//
//   npm run build
//   NODE_PATH=$(npm root -g) node tools/smoke-demo.mjs [--shots DIR] [--lang pl]
//
// Steps: connect with ?demo, demo speed 100x, CV, the Randles cell and EIS,
// CSV with the demo metadata, self-test, RTIA calibration, disconnect and
// connect again with the Demo button. Exit code 0 = OK.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const shots = opt('--shots');
const lang = opt('--lang', 'en');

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
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1, acceptDownloads: true });
const snap = async (name) => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.addInitScript((langCode) => {
  localStorage.setItem('ad5940app.lang', langCode);
  // A browser without Web Serial (Firefox, Safari, phones).
  delete Navigator.prototype.serial;
  // mailto: links are caught instead of opening an e-mail program.
  window.__mailto = [];
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target instanceof Element ? e.target.closest('a[href^="mailto:"]') : null;
      if (a) {
        e.preventDefault();
        window.__mailto.push(a.href);
      }
    },
    true,
  );
}, lang);

let ok = true;
const fail = (msg) => {
  ok = false;
  console.error('FAIL:', msg);
};
try {
  await page.goto(`${url}?demo`);
  await page.waitForSelector('.conn-connected', { timeout: 5000 });
  const label = await page.textContent('.dev-label');
  if (!/^demo · FW 0\.1\.0/.test(label ?? '')) fail(`device label: ${label}`);
  if (!(await page.isVisible('#demo-banner'))) fail('no demo banner');
  if (!(await page.isVisible('.banner-error'))) fail('no "no Web Serial" banner');
  if ((await page.inputValue('#sim-cell')) !== 'r10k') fail('cell is not r10k');
  await page.selectOption('#demo-speed', '100');
  await snap('demo-1-connected');

  // CV with the initial values: 201 points, 20 s at 1x.
  await page.click('.tab:text-is("CV")');
  const t0 = Date.now();
  await page.click('.tech-actions .btn-primary');
  await page.waitForSelector('.run-status.run-ok', { timeout: 20000 });
  if (Date.now() - t0 > 10000) fail(`CV took ${Date.now() - t0} ms at 100x`);
  if (!/201/.test((await page.textContent('.run-status')) ?? '')) fail('CV status');
  await snap('demo-2-cv');

  // Hover read-out: the point under the mouse on the 10 kΩ cell, I = E / 10 kΩ.
  {
    const box = await page.locator('.plot-panel .u-over').first().boundingBox();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.3);
    await page.waitForSelector('.hv-tip:not([hidden])', { timeout: 3000 });
    for (const sel of ['.hv-v', '.hv-h', '.hv-dot', '.hv-xtag', '.hv-ytag']) if (!(await page.isVisible(sel))) fail(`hover ${sel} not shown`);
    const tip = await page.textContent('.hv-tip');
    const num = (re) => Number((re.exec(tip)?.[1] ?? 'NaN').replace(',', '.').replace(/\s/g, ''));
    const E = num(/E = (-?[\d.,\s]+) mV/);
    const I = num(/I = (-?[\d.,\s]+) µA/);
    if (!(Math.abs(I - E / 10) < 0.5)) fail(`hover read-out ${JSON.stringify(tip)}`);
    const tag = Number((await page.textContent('.hv-xtag')).replace(',', '.'));
    if (tag !== E) fail(`x tag ${tag} vs E ${E}`);
    console.log(`hover: E=${E} mV I=${I} µA`);
    await page.mouse.move(1, 1);
    if (await page.isVisible('.hv-tip')) fail('hover tip stays after leaving the plot');
  }

  // Randles cell, EIS.
  await page.selectOption('#sim-cell', 'randles');
  await page.waitForSelector('.log-row:has-text("\\"cell\\":\\"randles\\"")', { timeout: 5000 });
  await page.click('.tab:text-is("EIS")');
  await page.click('.tech-actions .btn-primary');
  await page.waitForSelector('.run-status.run-ok', { timeout: 30000 });
  if (!(await page.locator('.plot-eis').count())) fail('no EIS plot');
  await snap('demo-3-eis');
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.locator('.data-row:has(.data-facts:text-matches("^EIS "))').first().locator('button:text-is("CSV")').click(),
  ]);
  const csv = readFileSync(await dl.path(), 'utf8');
  if (!csv.includes('\n# info.board: demo\n') || !csv.includes('\n# sim_cell: randles\n')) fail('CSV metadata of the demo');
  const zRows = csv.split('\n').filter((l) => /^\d/.test(l));
  if (zRows.length !== 51) fail(`EIS CSV rows ${zRows.length}`);

  // Self-test and calibration.
  await page.click('.dev-panel .panel-head button:nth-of-type(3)');
  await page.waitForSelector('.st-summary .verdict-pass', { timeout: 5000 });
  await page.click('#cal-all');
  await page.check('#confirm-check');
  await page.click('#confirm-ok');
  await page.waitForSelector('.cal-state.cal-ok', { timeout: 15000 });
  await snap('demo-4-service');

  // Firmware on the site: pre-release mark and the ADI licence next to it.
  await page.click('.svc summary >> nth=2');
  await page.waitForSelector('#fw-download', { timeout: 5000 });
  if (!(await page.isVisible('#fw-prerelease'))) fail('no pre-release mark on the firmware');
  const adiHref = await page.getAttribute('#fw-license-adi', 'href');
  if (adiHref !== 'firmware/LICENSE-ADI.txt') fail(`ADI licence link ${adiHref}`);

  // Licences window from the footer.
  await page.click('#licenses-link');
  await page.waitForSelector('dialog.lic-dialog[open]');
  if (!/MIT License/.test((await page.textContent('#lic-text')) ?? '')) fail('app licence');
  await page.click('#lic-uplot');
  if (!/Leon Sorokin/.test((await page.textContent('#lic-text')) ?? '')) fail('uPlot licence');
  await page.click('#lic-adi');
  await page.waitForFunction(() => /2019-01-10-7CBSD SLA[\s\S]*LWSCIARS-CTSLA/.test(document.querySelector('#lic-text')?.textContent ?? ''), null, { timeout: 5000 });
  await page.click('#lic-other');
  await page.waitForFunction(() => /TinyUSB/.test(document.querySelector('#lic-text')?.textContent ?? ''), null, { timeout: 5000 });
  await page.click('#lic-close');

  // About panel: the interest list form opens an e-mail (Q-A08).
  if (!(await page.isVisible('.about-panel'))) fail('no about panel');
  if (!(await page.isVisible('#interest-form'))) fail('no interest form');
  const addr = await page.locator('#interest-address').evaluate((a) => [a.textContent, a.getAttribute('href')]);
  if (addr[0] !== 'potentiostat@wavecross.eu' || addr[1] !== 'mailto:potentiostat@wavecross.eu') fail(`address link ${addr}`);
  const mails = {};
  for (const l of ['en', 'pl']) {
    if ((await page.textContent('.topbar .btn-ghost')) !== (l === 'en' ? 'Polski' : 'English')) await page.click('.topbar .btn-ghost');
    const guide = await page.getAttribute('#guide-link', 'href');
    if (guide !== `https://github.com/tutu5909/ad5940_app/blob/main/docs/${l === 'pl' ? 'GUIDE.md' : 'GUIDE.en.md'}`) fail(`guide link (${l}) ${guide}`);
    await page.fill('#interest-note', l === 'en' ? 'Teaching & EIS?' : 'Dydaktyka, żółć & EIS?');
    await page.click('#interest-send');
    await page.waitForFunction(() => window.__mailto.length > 0, null, { timeout: 5000 });
    const href = await page.evaluate(() => window.__mailto.pop());
    const u = new URL(href);
    mails[l] = { to: u.pathname, subject: u.searchParams.get('subject'), body: u.searchParams.get('body') };
  }
  console.log(JSON.stringify(mails, null, 1));
  const want = {
    en: { subject: 'AD5941 potentiostat: interest list', first: 'Please let me know when the board is available.', note: 'Teaching & EIS?' },
    pl: { subject: 'Potencjostat AD5941: lista zainteresowanych', first: 'Proszę o informację, gdy płytka będzie dostępna.', note: 'Dydaktyka, żółć & EIS?' },
  };
  for (const l of ['en', 'pl']) {
    const m = mails[l];
    if (m.to !== 'potentiostat@wavecross.eu') fail(`${l} mail to ${m.to}`);
    if (m.subject !== want[l].subject) fail(`${l} subject ${m.subject}`);
    if (m.body !== `${want[l].first}\n\n${want[l].note}`) fail(`${l} body ${JSON.stringify(m.body)}`);
  }
  await snap('demo-5-about');

  // Disconnect, then the Demo button.
  await page.click('.topbar .btn-primary');
  await page.waitForSelector('.conn-disconnected', { timeout: 5000 });
  if (await page.isVisible('#demo-banner')) fail('demo banner after disconnect');
  if (!(await page.isDisabled('.topbar .btn-primary'))) fail('Connect enabled without Web Serial');
  await page.click('#demo-btn');
  await page.waitForSelector('.conn-connected', { timeout: 5000 });
  if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
} catch (e) {
  fail(String(e));
  await snap('demo-error');
} finally {
  await browser.close();
  server.close();
}
console.log(ok ? 'smoke-demo: OK' : 'smoke-demo: FAILED');
process.exit(ok ? 0 : 1);
