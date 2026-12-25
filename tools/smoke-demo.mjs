#!/usr/bin/env node
// Browser smoke test of the demo mode (A6): the built app (dist/) in Chromium
// with the Web Serial API removed, as in a browser without it. Opened with
// ?demo, the app connects the built-in demo device by itself.
//
//   npm run build
//   NODE_PATH=$(npm root -g) node tools/smoke-demo.mjs [--shots DIR] [--lang pl]
//
// Steps: connect with ?demo, the first-run guide, the interface mode kept
// after a reload, demo speed 100x, the cell test preset (CV, R from the
// slope), the Randles preset and EIS, CSV with the demo metadata, the circuit
// fit (values, CSV, JSON, own circuit, a drifting sample from a file, a fit
// while another measurement runs), EIS at OCP, peaks (none on a resistor; a
// simulated CV and DPV from files: values, handles, bounds by hand, CSV, JSON,
// calibration line),
// seconds and a Stop message in the simple interface, the dark theme,
// self-test, RTIA calibration, firmware, licences, the interest e-mail,
// disconnect and connect again with the Demo button. Exit code 0 = OK.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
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
// Settings: open the popover, click, close it (links close it themselves).
const settingsDo = async (sel) => {
  if (!(await page.isVisible('#settings'))) await page.click('#settings-btn');
  await page.click(sel);
  if (await page.isVisible('#settings')) await page.keyboard.press('Escape');
};
try {
  await page.goto(`${url}?demo`);
  await page.waitForSelector('.conn-connected', { timeout: 5000 });
  // First run: the guide opens and can be skipped; it does not come back.
  await page.waitForSelector('dialog#guide[open]', { timeout: 3000 });
  await snap('demo-0-guide');
  await page.click('#guide-skip');
  if (await page.isVisible('dialog#guide[open]')) fail('guide still open after skip');
  const label = await page.textContent('.dev-label');
  if (label !== 'demo') fail(`device label (simple): ${label}`);
  if (!(await page.isVisible('#demo-pill'))) fail('no demo pill');
  if (!(await page.isVisible('.banner-error'))) fail('no "no Web Serial" banner');
  if ((await page.inputValue('#sim-cell')) !== 'r10k') fail('cell is not r10k');
  if (await page.isVisible('.side-tabs')) fail('advanced tabs in the simple interface');
  if (await page.isVisible('#page-log')) fail('log in the simple interface');

  // The advanced interface is remembered after a reload (guide stays closed).
  await settingsDo('#mode-advanced');
  await page.reload();
  await page.waitForSelector('.conn-connected', { timeout: 5000 });
  if (await page.isVisible('dialog#guide[open]')) fail('guide opened again after skip');
  if (!(await page.isVisible('#tab-log'))) fail('advanced interface not kept after reload');
  if (!/^demo · FW 0\.1\.0/.test((await page.textContent('.dev-label')) ?? '')) fail('device label (advanced)');
  await page.click('#tab-device');
  await page.selectOption('#demo-speed', '100');
  await settingsDo('#mode-simple');
  if (await page.isVisible('#tab-log')) fail('tabs after going back to simple');

  // Dummy cell test (preset): CV 0 → 500 → −500 → 0 mV, 201 points, R from the slope.
  await page.selectOption('#preset', 'test-r10k');
  if (!/JP1/.test((await page.textContent('#preset-hint')) ?? '')) fail('preset hint');
  if ((await page.inputValue('#f-cv-I_max_nA')) !== '100000') fail('current range of the cell test');
  const t0 = Date.now();
  await page.click('#tech-start');
  await page.waitForSelector('.run-status.run-ok', { timeout: 20000 });
  if (Date.now() - t0 > 10000) fail(`CV took ${Date.now() - t0} ms at 100x`);
  if (!/201/.test((await page.textContent('.run-status')) ?? '')) fail('CV status');
  const rText = (await page.textContent('#run-resistor b')) ?? '';
  const R = Number(/R = ([\d.,]+) kΩ/.exec(rText)?.[1]?.replace(',', '.'));
  if (!(Math.abs(R - 10) < 0.3)) fail(`resistor reading ${rText}`);
  console.log(`cell test: ${rText}`);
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

  // Randles preset: switches the demo cell; EIS at a fixed E dc.
  await page.selectOption('#preset', 'test-randles');
  await page.waitForFunction(() => document.querySelector('#sim-cell')?.value === 'randles', null, { timeout: 5000 });
  if (await page.isChecked('#f-eis-at_ocp')) fail('Randles test should not be at OCP');
  await page.click('#tech-start');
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

  // Circuit fit: the values of the dummy cell, a line on both plots, the files.
  const num1 = (s) => Number(s.replace(/\s/g, '').replace(',', '.'));
  const PRE = { G: 1e9, M: 1e6, k: 1e3, '': 1, m: 1e-3, µ: 1e-6, n: 1e-9, p: 1e-12 };
  const fitValue = async (sym) => {
    const text = (await page.textContent(`#an-values tr[data-param="${sym}"] td:last-child`)) ?? '';
    const g = /^([\d.,]+)(?: ± [<\d., ]+)? ([GMkmµnp]?)[ΩF]$/.exec(text);
    return g ? num1(g[1]) * PRE[g[2]] : NaN;
  };
  const fit = async () => {
    await page.click('#an-fit');
    await page.waitForSelector('#an-values', { timeout: 10000 });
  };
  if ((await page.locator('.an-card').count()) !== 4) fail('simple interface: not 4 circuits');
  await fit();
  for (const [sym, want] of [['Rs', 100], ['Rct', 1e4], ['Cdl', 1e-7]]) {
    const v = await fitValue(sym);
    if (!(Math.abs(v / want - 1) < 0.01)) fail(`fit ${sym} = ${v}, expected ${want}`);
  }
  if ((await page.getAttribute('#an-check', 'data-verdict')) !== 'ok') fail('data check of the dummy cell');
  if ((await page.getAttribute('#an-quality', 'data-quality')) !== 'good') fail('fit quality');
  console.log(`fit: ${(await page.locator('#an-values tr').allTextContents()).join(' | ')}`);
  await snap('demo-3b-fit');
  const download = async (sel) => {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), typeof sel === 'string' ? page.click(sel) : sel.click()]);
    return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') };
  };
  const fc = await download('#an-csv');
  if (!/_fit\.csv$/.test(fc.name) || !fc.text.includes('\nparam,element,value,std_err,unit,status\nRs,R0,')) fail(`fit CSV ${fc.name}`);
  const js = await download(page.locator('.data-row').first().locator('button:text-is("JSON")'));
  if (JSON.parse(js.text).analysis?.fit?.circuit !== 'randles') fail('no analysis in the JSON');
  await page.setInputFiles('#data-file', { name: 'back.json', mimeType: 'application/json', buffer: Buffer.from(js.text) });
  await page.waitForFunction(() => document.querySelectorAll('#an-pick option').length === 2, null, { timeout: 5000 });
  if (!(await page.isVisible('#an-values'))) fail('no fit after opening the JSON');

  // A sample that changed while it was measured: below 10 Hz the impedance grows.
  const drift = csv.split('\n').map((l) => {
    if (!/^\d/.test(l)) return l;
    const c = l.split(',');
    const k = 1 + 0.3 * Math.max(0, Math.log10(10 / Number(c[2]))) ** 2;
    for (const i of [3, 4, 5]) c[i] = String(Number(c[i]) * k);
    return c.join(',');
  }).join('\n').replace(/# name: .*/, '# name: drift');
  await page.setInputFiles('#data-file', { name: 'drift.csv', mimeType: 'text/csv', buffer: Buffer.from(drift) });
  await page.waitForFunction(() => document.querySelector('#an-pick')?.selectedOptions[0]?.textContent === 'drift', null, { timeout: 5000 });
  await fit();
  if ((await page.getAttribute('#an-check', 'data-verdict')) !== 'low') fail(`drift verdict ${await page.textContent('#an-check')}`);
  console.log(`drift: ${await page.textContent('#an-check')}`);
  await snap('demo-3c-drift');

  // A fit does not stop a running measurement: CA in the background, a fit of the older EIS.
  await page.click('#tech-change');
  await page.click('.tcard[data-tech="ca"]');
  await page.fill('#f-ca-t_ms', '400');
  await page.click('#tech-start');
  await page.waitForSelector('.run-status.run-busy', { timeout: 5000 });
  if (await page.isVisible('#analysis')) fail('analysis panel at a CA measurement');
  await page.locator('.data-row:has(.data-facts:text-matches("^EIS ")) .data-show').last().check();
  await page.waitForSelector('#analysis:not([hidden])');
  if (await page.isVisible('#an-change')) await page.click('#an-change');
  await page.click('.an-card:has(input[value="twoRc"])');
  await fit();
  if (!(await page.isVisible('.run-status.run-busy'))) fail('the CA ended before the fit: make it longer');
  await page.waitForSelector('.run-status.run-ok', { timeout: 20000 });
  if (!/4000/.test((await page.textContent('.run-status')) ?? '')) fail(`CA during a fit: ${await page.textContent('.run-status')}`);
  if ((await page.locator('#an-values .an-warn-row').count()) < 2) fail('no warning for a second time constant that is not there');

  // Own circuit (advanced): an error in plain words, then a fit of a part of the range.
  await settingsDo('#mode-advanced');
  await page.click('#an-change');
  if ((await page.locator('.an-card').count()) !== 6) fail('advanced interface: not 6 circuits');
  await page.click('.an-card:has(input[value="custom"])');
  await page.fill('#an-code', 'R0-p(R1,X1)');
  await page.click('#an-fit');
  await page.waitForSelector('#an-error');
  if (!/X1/.test((await page.textContent('#an-error')) ?? '')) fail('circuit error');
  await page.fill('#an-code', 'R0-p(R1,CPE1)');
  await page.fill('#an-fmin', '20');
  await fit();
  if ((await page.locator('#an-values tr[data-param="CPE1.Q"]').count()) !== 1) fail('own circuit values');
  await snap('demo-3d-own');
  await page.click('#an-remove');
  if (!(await page.isVisible('#an-fit'))) fail('fit not removed');
  await settingsDo('#mode-simple');

  // EIS at OCP: OCP 10 s first, then the EIS at its mean; both in the list.
  await page.selectOption('#preset', 'eis-ocp');
  if (!(await page.isChecked('#f-eis-at_ocp')) || !(await page.isDisabled('#f-eis-E_dc_mV'))) fail('EIS at OCP form');
  const rows0 = await page.locator('.data-row').count();
  await page.click('#tech-start');
  await page.waitForSelector('.seq-step:not([hidden])', { timeout: 5000 });
  await page.waitForFunction((n) => document.querySelectorAll('.data-row').length === n + 2 && !document.querySelector('.seq-step:not([hidden])') && document.querySelector('.run-status.run-ok'), rows0, { timeout: 60000 });
  const names = await page.locator('.data-name').evaluateAll((els) => els.slice(0, 2).map((e) => e.value));
  if (!/^EIS at OCP \(E dc = -?\d+ mV\)$/.test(names[0] ?? '') || names[1] !== 'OCP before EIS') fail(`EIS at OCP names ${JSON.stringify(names)}`);
  console.log(`EIS at OCP: ${names[0]}`);

  // Peaks (A10): a resistor has none, and the page says so.
  const value = async (sel) => Number(((await page.textContent(sel)) ?? '').replace(',', '.').replace('−', '-').match(/-?[\d.]+/)?.[0]);
  const near = (name, x, want, tol) => {
    if (!(Math.abs(x - want) <= tol)) fail(`${name}: ${x}, expected ${want} ± ${tol}`);
  };
  await page.locator('.data-row:has(.data-facts:text-matches("^CV ")) .data-show').last().check();
  if (await page.isVisible('#analysis')) fail('EIS analysis at a CV');
  await page.click('#pk-find');
  await page.waitForSelector('#pk-none', { timeout: 5000 });
  await page.click('#pk-remove');

  // A reversible couple from a file (E° = 230 mV): both peaks, their distance and ratio.
  await page.setInputFiles('#data-file', sampleCv());
  await page.waitForFunction(() => document.querySelector('#pk-pick')?.selectedOptions[0]?.textContent === 'CV (sim)', null, { timeout: 5000 });
  await page.locator('.data-row .data-show:checked').last().click();
  await page.click('#pk-find');
  await page.waitForSelector('[data-pair="ratio"]', { timeout: 5000 });
  if ((await page.locator('.pk-card').count()) !== 2) fail(`CV peaks: ${await page.locator('.pk-card').count()}`);
  near('dEp', await value('[data-pair="dE"] td:last-child'), 58, 2);
  near('E half', await value('[data-pair="half"] td:last-child'), 230, 2);
  near('ratio', await value('[data-pair="ratio"] td:last-child'), 1, 0.05);
  near('Ip', await value('[data-peak="1"] [data-v="height"]'), 30, 1);
  await snap('demo-3e-peaks');

  // Bounds by hand: a handle on the plot, a number, the keyboard; then back.
  await page.click('[data-fix="1"]');
  if ((await page.locator('.pk-handle:visible').count()) !== 2) fail('no handles on the plot');
  const h0 = await value('[data-peak="1"] [data-v="height"]');
  const grip = await page.locator('.pk-handle[data-handle="b"]').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + 60, grip.y + grip.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction((h) => parseFloat(document.querySelector('[data-peak="1"] [data-v="height"]').textContent.replace(',', '.')) < h - 0.5, h0, { timeout: 5000 });
  if (!(await page.isVisible('#pk-auto'))) fail('no way back to automatic');
  await page.fill('#pk-b', '90');
  await page.press('#pk-b', 'Enter');
  await page.waitForFunction((h) => Math.abs(parseFloat(document.querySelector('[data-peak="1"] [data-v="height"]').textContent.replace(',', '.')) - h) < 0.1, h0, { timeout: 5000 });
  await page.focus('.pk-handle[data-handle="b"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('.pk-handle[data-handle="b"]').getAttribute('aria-valuenow') === '91', null, { timeout: 5000 });
  await page.fill('#pk-a', 'x');
  await page.press('#pk-a', 'Enter');
  await page.waitForSelector('#pk-error', { timeout: 5000 });
  await snap('demo-3f-bounds');
  await page.click('#pk-done');
  if (await page.isVisible('#pk-error')) fail('error stays after Done');
  await page.click('[data-fix="2"]');
  await page.click('#pk-del');
  await page.waitForFunction(() => document.querySelectorAll('.pk-card').length === 1, null, { timeout: 5000 });
  await page.selectOption('#pk-add', { index: 2 });
  await page.waitForFunction(() => document.querySelectorAll('.pk-card').length === 2 && document.querySelector('.pk-edit'), null, { timeout: 5000 });
  near('added peak', await value('[data-peak="2"] .pk-head b'), 200, 6);
  await page.selectOption('#pk-base', 'tangent');
  await page.waitForFunction(() => /[−-]2\d[.,]/.test(document.querySelector('[data-peak="2"] [data-v="height"]').textContent), null, { timeout: 5000 });
  await page.click('#pk-auto');
  await page.waitForFunction(() => !document.querySelector('#pk-auto') && document.querySelectorAll('.pk-card').length === 2, null, { timeout: 5000 });
  near('automatic again', await value('[data-peak="1"] [data-v="height"]'), h0, 0.001);

  // Files: a separate CSV, and the peaks in the JSON.
  const pkCsv = await download('#pk-csv');
  if (!pkCsv.name.endsWith('_peaks.csv')) fail(`peaks file ${pkCsv.name}`);
  if (!/pair1\.ratio_nicholson: 1\.0/.test(pkCsv.text)) fail('Nicholson ratio in the CSV');
  const pkJson = (await download('.data-row.shown .data-actions button:nth-of-type(2)')).text;
  if (JSON.parse(pkJson).analysis?.peaks?.length !== 2) fail('no peaks in the JSON');
  await page.locator('.data-row.shown .btn-ghost').click();
  await page.setInputFiles('#data-file', { name: 'peaks.json', mimeType: 'application/json', buffer: Buffer.from(pkJson) });
  await page.waitForSelector('[data-pair="ratio"]', { timeout: 5000 });
  await page.locator('.data-row.shown .btn-ghost').click();

  // Calibration line: five standards and a sample of 15 µM.
  const levels = [2, 5, 10, 20, 50];
  await page.setInputFiles('#data-file', [...levels.map((c) => sampleDpv(c)), sampleDpv(15, 'sample', 5)]);
  await page.waitForFunction(() => document.querySelector('#pk-pick')?.selectedOptions[0]?.textContent === 'sample', null, { timeout: 5000 });
  await page.click('#pk-cal summary');
  for (const [i, c] of levels.entries()) {
    await page.locator('#pk-std input').nth(i).fill(String(c));
    await page.keyboard.press('Tab');
    await page.waitForFunction((k) => /\d/.test(document.querySelectorAll('#pk-std tr')[k + 1].lastChild.textContent), i, { timeout: 5000 });
  }
  await page.click('#pk-find');
  await page.waitForSelector('[data-cal="unknown"]', { timeout: 5000 });
  near('sample from the line', await value('[data-cal="unknown"] td:last-child'), 15, 1);
  if ((await value('[data-cal="r2"] td:last-child')) < 0.995) fail('R² of the line');
  if (!(await page.isVisible('.pk-chart canvas'))) fail('no chart of the line');
  console.log(`calibration: ${await page.textContent('#pk-eq')}; ${await page.textContent('#pk-line')}`);
  await snap('demo-3g-calibration');
  const calText = (await download('#pk-cal-csv')).text;
  if (!/# lod_formula: 3\.3 \* residual_sd/.test(calText) || calText.trim().split('\n').filter((l) => !l.startsWith('#')).length !== 6) fail('calibration CSV');
  await page.selectOption('#pk-unit', 'mM');
  if (!/ mM$/.test((await page.textContent('[data-cal="lod"] td:last-child')) ?? '')) fail('unit of the line');

  // Durations in seconds in the simple interface; Stop gives a plain message.
  await page.click('#tech-change');
  await page.click('.tcard[data-tech="ocp"]');
  if ((await page.inputValue('#f-ocp-t_ms')) !== '10') fail(`OCP time in s: ${await page.inputValue('#f-ocp-t_ms')}`);
  await page.fill('#f-ocp-t_ms', '0,0001');
  if (!/0\.001 … 86400 s/.test((await page.textContent('#f-ocp-t_ms-err')) ?? '')) fail(`range in s: ${await page.textContent('#f-ocp-t_ms-err')}`);
  await page.fill('#f-ocp-t_ms', '600');
  if (!/6000 points/.test((await page.textContent('.plan')) ?? '')) fail(`OCP plan ${await page.textContent('.plan')}`);
  await page.click('#tech-start');
  await page.waitForSelector('.run-status.run-busy', { timeout: 5000 });
  await page.click('#tech-stop');
  await page.waitForSelector('.notice[data-msg="run.aborted"]', { timeout: 5000 });
  await page.fill('#f-ocp-t_ms', '10');

  // Dark theme: page and plots follow it.
  await settingsDo('#theme-dark');
  if ((await page.getAttribute('html', 'data-theme')) !== 'dark') fail('no dark theme');
  if ((await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) !== 'rgb(17, 21, 19)') fail('dark background');
  await snap('demo-4-dark');
  await settingsDo('#theme-light');
  if ((await page.getAttribute('html', 'data-theme')) !== 'light') fail('light theme back');

  // Advanced interface: self-test and calibration.
  await settingsDo('#mode-advanced');
  await page.click('#tab-device');
  await page.click('.dev-panel .panel-head button:nth-of-type(3)');
  await page.waitForSelector('.st-summary .verdict-pass', { timeout: 5000 });
  await page.click('#tab-service');
  await page.click('#cal-all');
  await page.check('#confirm-check');
  await page.click('#confirm-ok');
  await page.waitForSelector('.cal-state.cal-ok', { timeout: 15000 });
  await snap('demo-5-service');

  // Firmware on the site: pre-release mark and the ADI licence next to it.
  await page.click('.svc summary >> nth=2');
  await page.waitForSelector('#fw-download', { timeout: 5000 });
  if (!(await page.isVisible('#fw-prerelease'))) fail('no pre-release mark on the firmware');
  const adiHref = await page.getAttribute('#fw-license-adi', 'href');
  if (adiHref !== 'firmware/LICENSE-ADI.txt') fail(`ADI licence link ${adiHref}`);
  await page.click('#tab-log');
  if (!(await page.isVisible('.log-row'))) fail('no log rows');
  await settingsDo('#mode-simple');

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

  // About the device (Settings → About): the interest list form opens an e-mail (Q-A08).
  await settingsDo('#set-about');
  if (!(await page.isVisible('.about-panel'))) fail('no about panel');
  if (!(await page.isVisible('#interest-form'))) fail('no interest form');
  const addr = await page.locator('#interest-address').evaluate((a) => [a.textContent, a.getAttribute('href')]);
  if (addr[0] !== 'potentiostat@wavecross.eu' || addr[1] !== 'mailto:potentiostat@wavecross.eu') fail(`address link ${addr}`);
  const mails = {};
  for (const l of ['en', 'pl']) {
    await settingsDo(`#lang-${l}`);
    const guide = await page.getAttribute('#guide-link', 'href');
    if (guide !== `https://github.com/tutu5909/ad5940_app/blob/main/docs/${l === 'pl' ? 'GUIDE.md' : 'GUIDE.en.md'}`) fail(`guide link (${l}) ${guide}`);
    // Product page in the page language (DECISIONS A-037): footer and the about panel.
    const product = `https://potentiostat.wavecross.eu/${l === 'pl' ? '' : 'en/'}`;
    for (const sel of ['#product-link', '#about-product']) {
      const href = await page.getAttribute(sel, 'href');
      if (href !== product) fail(`product link ${sel} (${l}) ${href}`);
    }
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
  await settingsDo(`#lang-${lang}`);

  // The guide comes back from Settings.
  await settingsDo('#set-guide');
  await page.waitForSelector('dialog#guide[open]', { timeout: 3000 });
  await page.click('#guide-next');
  await page.click('#guide-next');
  await page.click('#guide-test');
  if ((await page.inputValue('#preset')) !== 'test-r10k') fail('guide did not load the cell test');

  // Disconnect, then the Demo button.
  await page.click('#conn-btn');
  await page.waitForSelector('.conn-disconnected', { timeout: 5000 });
  if (await page.isVisible('#demo-pill')) fail('demo pill after disconnect');
  if (!(await page.isDisabled('#conn-btn'))) fail('Connect enabled without Web Serial');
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
