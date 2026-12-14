#!/usr/bin/env node
// Browser smoke test: the built app (dist/) in Chromium, with navigator.serial
// replaced by a bridge to `simdev` (the SIM firmware built on the PC,
// ad5940_firmware tools/simdev). No board needed.
//
//   npm run build
//   NODE_PATH=$(npm root -g) node tools/smoke-simdev.mjs --simdev /path/to/simdev [--shot out.png] [--lang pl] [--script actions.json]
//
// Default actions: connect, Status, Self-test; then checks the page shows the
// self-test result. Exit code 0 = OK.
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
const shot = opt('--shot');
const lang = opt('--lang', 'en');
const speed = opt('--speed', '20');
if (!simdevPath || !existsSync(simdevPath)) {
  console.error('usage: smoke-simdev.mjs --simdev PATH [--shot out.png] [--lang en|pl]');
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
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: shot ? 2 : 1 });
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
  if (shot) await page.screenshot({ path: shot, fullPage: true });
} catch (e) {
  fail(String(e));
  if (shot) await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
}
if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
await browser.close();
sim?.kill();
server.close();
console.log(ok ? 'smoke: OK' : 'smoke: FAILED');
process.exit(ok ? 0 : 1);
