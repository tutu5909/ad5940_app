#!/usr/bin/env node
// Browser smoke test: the built app (dist/) in Chromium, with navigator.serial
// replaced by a bridge to `simdev` (the SIM firmware built on the PC,
// ad5940_firmware tools/simdev). No board needed.
//
//   npm run build
//   NODE_PATH=$(npm root -g) node tools/smoke-simdev.mjs --simdev /path/to/simdev [--shots DIR] [--lang pl]
//
// Steps: connect, Status, Self-test, CV from the form (default values), EIS
// on the Randles cell, CA stopped with Stop; then files (A4): CSV download,
// PNG, two CVs on one plot, opening potctl files, live recording to a file
// (the file picker is replaced by a fake); then service (A5): RTIA
// calibration with its confirmation, a CV that uses it, clearing it, 3V3_AUX
// and I2C scan, restart to BOOTSEL. Each step checks the page; with
// --shots a screenshot per step goes to DIR. Exit code 0 = OK.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';

// Playwright is not a dependency of the app: use a global install (NODE_PATH=$(npm root -g)).
const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const simdevPath = opt('--simdev', process.env.SIMDEV);
const shots = opt('--shots');
const lang = opt('--lang', 'en');
const speed = opt('--speed', '100');
if (!simdevPath || !existsSync(simdevPath)) {
  console.error('usage: smoke-simdev.mjs --simdev PATH [--shots DIR] [--lang en|pl]');
  process.exit(2);
}

// ---- static server for dist/ ----------------------------------------------
const dist = resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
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

// ---- simdev ------------------------------------------------------------------
let sim = null;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 });
const snap = async (name) => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.exposeFunction('__simOpen', () => {
  sim = spawn(simdevPath, ['--speed', speed], { stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: sim.stdout }).on('line', (line) => {
    page.evaluate((l) => window.__simLine(l), line).catch(() => {});
  });
  sim.on('exit', () => page.evaluate(() => window.__simExit()).catch(() => {}));
});
await page.exposeFunction('__simWrite', (text) => sim?.stdin.write(text));
await page.exposeFunction('__simClose', () => {
  sim?.stdin.end();
});

await page.addInitScript((langCode) => {
  localStorage.setItem('ad5940app.lang', langCode);
  // The service steps need the advanced interface; the first-run guide is tested in smoke-demo.
  localStorage.setItem('ad5940app.mode', 'advanced');
  localStorage.setItem('ad5940app.guideDone', '1');
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  let ctrl = null;
  const listeners = new Set();
  const port = {
    readable: null,
    writable: null,
    getInfo: () => ({ usbVendorId: 0x2e8a, usbProductId: 0x000a }),
    async open() {
      this.readable = new ReadableStream({ start: (c) => (ctrl = c) });
      this.writable = new WritableStream({ write: (chunk) => window.__simWrite(dec.decode(chunk)) });
      await window.__simOpen();
    },
    async setSignals() {},
    async close() {
      await window.__simClose();
    },
  };
  window.__simLine = (l) => ctrl?.enqueue(enc.encode(l + '\n'));
  window.__simExit = () => {
    try {
      ctrl?.close();
    } catch {}
  };
  // Live recording: a fake file picker that keeps what is written.
  window.__rec = { chunks: [], closed: false, name: '' };
  window.showSaveFilePicker = async (o) => {
    window.__rec.name = o.suggestedName;
    return {
      name: o.suggestedName,
      createWritable: async () => ({
        write: async (d) => void window.__rec.chunks.push(d),
        close: async () => void (window.__rec.closed = true),
      }),
    };
  };
  Object.defineProperty(navigator, 'serial', {
    value: {
      requestPort: async () => port,
      getPorts: async () => [port],
      addEventListener: (t, f) => listeners.add(f),
      removeEventListener: (t, f) => listeners.delete(f),
    },
  });
}, lang);

let ok = true;
const fail = (msg) => {
  ok = false;
  console.error('FAIL:', msg);
};
/** Advanced interface: the right column has tabs. */
const tab = (name) => page.click(`#tab-${name}`);
/** Choose a technique card (the cards open with "Change"). */
const pick = async (tech) => {
  if (await page.isVisible('#tech-change')) await page.click('#tech-change');
  await page.click(`.tcard[data-tech="${tech}"]`);
};
try {
  await page.goto(url);
  await page.click('.topbar .btn-primary');
  await page.waitForSelector('.conn-connected', { timeout: 5000 });
  const label = await page.textContent('.dev-label');
  if (!label?.includes('SN E6614103E7452D2F')) fail(`device label: ${label}`);
  await tab('device');
  await page.click('.dev-panel .panel-head button:nth-of-type(2)'); // Status
  await page.waitForSelector('.dev-content table >> nth=1', { timeout: 5000 });
  await page.click('.dev-panel .panel-head button:nth-of-type(3)'); // Self-test
  await page.waitForSelector('.st-summary .verdict-pass', { timeout: 10000 });
  const rows = await page.locator('.dev-content table').last().locator('tbody tr').count();
  if (rows < 5) fail(`only ${rows} self-test rows`);
  const logRows = await page.locator('.log-row').count();
  if (logRows < 5) fail(`only ${logRows} log rows`);
  await snap('1-selftest');

  // CV from the form with its initial values (dummy cell r10k).
  await pick('cv');
  await page.click('#tech-start');
  await page.waitForSelector('.tech-foot .run-status.run-ok', { timeout: 20000 });
  const cvStatus = await page.textContent('.run-status');
  if (!/201/.test(cvStatus ?? '')) fail(`CV status: ${cvStatus}`);
  if ((await page.locator('.plot-panel canvas').count()) < 1) fail('no plot canvas');
  await snap('2-cv');

  // Invalid input blocks the start button.
  await page.fill('#f-cv-E_v1_mV', '1500');
  if (!(await page.isDisabled('#tech-start'))) fail('start enabled with E_v1_mV 1500');
  if (!(await page.locator('#f-cv-E_v1_mV-err').textContent())?.includes('1000')) fail('no range message');
  const height = await page.evaluate(() => document.body.scrollHeight);
  if (height > 2400) fail(`page grew to ${height} px (plot resize loop?)`);
  await snap('3-invalid');
  await page.click('#tech-reset'); // defaults

  // EIS on the Randles cell.
  await tab('log');
  await page.fill('.log-input', '{"type":"cmd","cmd":"sim_cell","cell":"randles"}');
  await page.press('.log-input', 'Enter');
  await pick('eis');
  await page.click('#tech-start');
  await page.waitForSelector('.tech-foot .run-status.run-ok', { timeout: 60000 });
  const eisStatus = await page.textContent('.run-status');
  if (!/51/.test(eisStatus ?? '')) fail(`EIS status: ${eisStatus}`);
  await snap('4-eis');

  // CA with abort while it runs.
  await pick('ca');
  await page.fill('#f-ca-t_ms', '600000');
  await page.click('#tech-start');
  await page.waitForFunction(() => /\d+ \/ \d+/.test(document.querySelector('.run-status')?.textContent ?? ''), null, { timeout: 10000 });
  await page.waitForTimeout(500);
  await page.click('#tech-stop');
  await page.waitForSelector('.tech-foot .run-status.run-warn', { timeout: 10000 });
  await snap('5-ca-aborted');

  // ---- A4: files -----------------------------------------------------------
  await tab('data');
  const rowOf = (tech) => page.locator(`.data-row:has(.data-facts:text-matches("^${tech} "))`);
  const nRows = await page.locator('.data-row').count();
  // CV, OCP and EIS (EIS at OCP is the default, DECISIONS A-033), CA.
  if (nRows !== 4) fail(`${nRows} rows in the measurement list, want 4`);
  if (!(await rowOf('OCP').count())) fail('no OCP before the EIS');
  const download = async (click) => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), click()]);
    return { name: dl.suggestedFilename(), data: readFileSync(await dl.path()) };
  };
  const cvCsv = await download(() => rowOf('CV').first().locator('button:text-is("CSV")').click());
  const cvText = cvCsv.data.toString('utf8');
  if (!/^cv_\d{8}-\d{6}\.csv$/.test(cvCsv.name)) fail(`CSV name ${cvCsv.name}`);
  if (!cvText.startsWith('# ad5940app_csv: 1\n') || !cvText.includes('\nn,t_us,E_mV,I_nA,ovl\n')) fail('CSV layout');
  if (cvText.split('\n').filter((l) => /^\d/.test(l)).length !== 201) fail('CSV rows != 201');
  const caPng = await download(() => page.click('#plot-png'));
  if (caPng.data.subarray(1, 4).toString() !== 'PNG' || caPng.data.length < 5000) fail(`PNG ${caPng.name} ${caPng.data.length} B`);

  // A second CV, then both on the plot.
  await pick('cv');
  await page.fill('#f-cv-E_v1_mV', '300');
  await page.fill('#f-cv-E_v2_mV', '-300');
  await page.click('#tech-start');
  await page.waitForSelector('.tech-foot .run-status.run-ok', { timeout: 20000 });
  await rowOf('CV').last().locator('.data-show').check();
  const shown = await page.locator('.data-row.shown').count();
  if (shown !== 2) fail(`${shown} shown, want 2 CVs`);
  if (!/2/.test((await page.textContent('.plot-sub')) ?? '')) fail('plot title is not a comparison');
  await snap('6-compare');

  // potctl files: a CV joins the plot, an EIS replaces it.
  await page.setInputFiles('#data-file', resolve('tests/fixtures/potctl/cv_r10k.csv'));
  await page.waitForFunction(() => document.querySelectorAll('.data-row.shown').length === 3, null, { timeout: 5000 });
  const cmpPng = await download(() => page.click('#plot-png'));
  if (!/^compare_/.test(cmpPng.name)) fail(`PNG name ${cmpPng.name}`);
  if (shots) writeFileSync(`${shots}/7-export.png`, cmpPng.data);
  await snap('7-compare-potctl');
  await page.setInputFiles('#data-file', resolve('tests/fixtures/potctl/eis_randles.csv'));
  await page.waitForFunction(() => document.querySelectorAll('.data-row.shown').length === 1, null, { timeout: 5000 });
  if (!(await page.locator('.plot-eis').count())) fail('EIS file did not switch the plot');
  await page.setInputFiles('#data-file', { name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('n,t_us\n1,2\n') });
  await page.waitForSelector('.log-row:has-text("bad.csv")', { state: 'attached', timeout: 5000 });

  // Live recording of a CV to a (fake) file.
  await page.check('#rec-live');
  await page.click('#tech-start');
  await page.waitForSelector('.tech-foot .run-status.run-ok', { timeout: 20000 });
  await page.waitForFunction(() => window.__rec.closed, null, { timeout: 5000 });
  const rec = await page.evaluate(() => ({ text: window.__rec.chunks.join(''), name: window.__rec.name }));
  const recRows = rec.text.split('\n').filter((l) => /^\d/.test(l)).length;
  if (recRows !== 121 || !rec.text.includes('\n# result: ok\n')) fail(`live file: ${recRows} rows, result line ${rec.text.includes('# result: ok')}`);
  await page.uncheck('#rec-live');
  await snap('8-files');

  // ---- A5: calibration and service -------------------------------------------
  await tab('service');
  await page.click('#cal-get');
  await page.waitForSelector('.cal-table tbody tr >> nth=25', { timeout: 10000 });
  if (!/nominal/.test((await page.textContent('.cal-state')) ?? '')) fail('cal state before calibration');
  await page.click('#cal-all');
  await page.waitForSelector('dialog.confirm[open]');
  if (!(await page.isDisabled('#confirm-ok'))) fail('calibration OK enabled before "no cell" is ticked');
  await page.check('#confirm-check');
  await page.click('#confirm-ok');
  await page.waitForSelector('.cal-state.cal-ok', { timeout: 15000 });
  const calNote = await page.textContent('.svc .run-status');
  if (!/26/.test(calNote ?? '')) fail(`calibration note: ${calNote}`);
  const sent = await page.locator('.log-row:has-text("cal_rtia")').first().textContent();
  if (!sent?.includes('"no_cell":true')) fail(`cal_rtia line: ${sent}`);
  await pick('cv');
  await page.click('#tech-start');
  await page.waitForSelector('.tech-foot .run-status.run-ok', { timeout: 20000 });
  if (!/calibration: yes/.test((await page.textContent('.run-info')) ?? '')) fail('CV does not use the calibration');
  await snap('9-calibrated');
  await page.click('#cal-clear');
  await page.click('#confirm-ok');
  await page.waitForSelector('.cal-state.cal-nominal', { timeout: 10000 });

  // J3: 3V3_AUX only after a confirmation, I2C scan.
  await page.click('.svc summary:text-is("Expansion connector J3")');
  await page.click('.svc summary:text-is("Firmware")');
  await page.click('#i2c-scan');
  await page.waitForFunction(() => /3V3_AUX/.test(document.querySelector('.i2c-out')?.textContent ?? ''), null, { timeout: 5000 });
  await page.click('#aux-on');
  await page.click('#confirm-cancel');
  if (!/off/.test((await page.textContent('.aux-state')) ?? '')) fail('aux changed after Cancel');
  await page.click('#aux-on');
  await page.click('#confirm-ok');
  await page.waitForSelector('.aux-state.aux-on', { timeout: 5000 });
  await page.click('#i2c-scan');
  await page.waitForFunction(() => /No I2C/.test(document.querySelector('.i2c-out')?.textContent ?? ''), null, { timeout: 5000 });
  await page.click('#aux-off');
  await page.waitForFunction(() => /off/.test(document.querySelector('.aux-state')?.textContent ?? ''), null, { timeout: 5000 });
  await page.selectOption('#led-mode', 'blink');
  await page.click('#led-set');
  await snap('10-service');

  // The firmware published with the site (Q-A06): version, link, SIM note.
  await page.waitForSelector('#fw-download', { timeout: 5000 });
  if (!/Newest firmware: \d/.test((await page.textContent('.fw-latest')) ?? '')) fail('no newest firmware line');
  if (!(await page.locator('.fw-sim').count())) fail('no SIM note next to the firmware');
  const fwHref = await page.getAttribute('#fw-download', 'href');
  const fwFile = await page.evaluate(async (href) => (await fetch(href)).arrayBuffer().then((b) => b.byteLength), fwHref);
  const fwJson = JSON.parse(readFileSync('dist/firmware/latest.json', 'utf8'));
  if (fwFile !== fwJson.size) fail(`firmware download ${fwFile} B, latest.json says ${fwJson.size}`);

  // Restart to the bootloader: the port goes away, the log says why.
  await page.click('#reboot-bootsel');
  await page.click('#confirm-ok');
  await page.waitForSelector('.conn-disconnected', { timeout: 5000 });
  if (!(await page.locator('.log-row:has-text("bootloader")').count())) fail('no bootloader note in the log');
  if (await page.locator('.log-row:has-text("Connection lost")').count()) fail('bootsel reported as a lost connection');
} catch (e) {
  fail(String(e));
  await snap('error').catch(() => {});
}
if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
await browser.close();
sim?.kill();
server.close();
console.log(ok ? 'smoke: OK' : 'smoke: FAILED');
process.exit(ok ? 0 : 1);
