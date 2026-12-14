#!/usr/bin/env node
// Browser smoke test: the built app (dist/) in Chromium, with navigator.serial
// replaced by a bridge to `simdev` (the SIM firmware built on the PC,
// ad5940_firmware tools/simdev). No board needed.
//
//   npm run build
//   NODE_PATH=$(npm root -g) node tools/smoke-simdev.mjs --simdev /path/to/simdev [--shots DIR] [--lang pl]
//
// Steps: connect, Status, Self-test, CV from the form (default values), then
// EIS on the Randles cell. Each step checks the page; with --shots a
// screenshot per step goes to DIR. Exit code 0 = OK.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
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
try {
  await page.goto(url);
  await page.click('.topbar .btn-primary');
  await page.waitForSelector('.conn-connected', { timeout: 5000 });
  const label = await page.textContent('.dev-label');
  if (!label?.includes('SN E6614103E7452D2F')) fail(`device label: ${label}`);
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
  await page.click('.tab:text-is("CV")');
  await page.click('.tech-actions .btn-primary');
  await page.waitForSelector('.run-status.run-ok', { timeout: 20000 });
  const cvStatus = await page.textContent('.run-status');
  if (!/201/.test(cvStatus ?? '')) fail(`CV status: ${cvStatus}`);
  if ((await page.locator('.plot-panel canvas').count()) < 1) fail('no plot canvas');
  await snap('2-cv');

  // Invalid input blocks the start button.
  await page.fill('#f-cv-E_v1_mV', '1500');
  if (!(await page.isDisabled('.tech-actions .btn-primary'))) fail('start enabled with E_v1_mV 1500');
  if (!(await page.locator('#f-cv-E_v1_mV ~ .field-err').textContent())?.includes('1000')) fail('no range message');
  const height = await page.evaluate(() => document.body.scrollHeight);
  if (height > 2400) fail(`page grew to ${height} px (plot resize loop?)`);
  await snap('3-invalid');
  await page.click('.tech-actions .btn-ghost'); // defaults

  // EIS on the Randles cell.
  await page.fill('.log-input', '{"type":"cmd","cmd":"sim_cell","cell":"randles"}');
  await page.press('.log-input', 'Enter');
  await page.click('.tab:text-is("EIS")');
  await page.click('.tech-actions .btn-primary');
  await page.waitForSelector('.run-status.run-ok', { timeout: 60000 });
  const eisStatus = await page.textContent('.run-status');
  if (!/51/.test(eisStatus ?? '')) fail(`EIS status: ${eisStatus}`);
  await snap('4-eis');

  // CA with abort while it runs.
  await page.click('.tab:text-is("CA")');
  await page.fill('#f-ca-t_ms', '600000');
  await page.click('.tech-actions .btn-primary');
  await page.waitForFunction(() => /\d+ \/ \d+/.test(document.querySelector('.run-status')?.textContent ?? ''), null, { timeout: 10000 });
  await page.waitForTimeout(500);
  await page.click('.tech-actions .btn-danger');
  await page.waitForSelector('.run-status.run-warn', { timeout: 10000 });
  await snap('5-ca-aborted');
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
