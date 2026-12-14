#!/usr/bin/env node
// Ask simdev (the SIM firmware) to accept or reject many technique parameter
// sets and save the answers to tests/fixtures/validation.json. The test
// tests/validate.test.ts checks that the app's validation agrees with every
// answer (DECISIONS A-014).
//
//   node tools/record-validation.mjs --simdev PATH
//
// Each case is a form: { tech, values: { param: "text" } }. Accepted ones are
// aborted right after the ack.
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const i = args.indexOf('--simdev');
const simdevPath = i >= 0 ? args[i + 1] : process.env.SIMDEV;
if (!simdevPath || !existsSync(simdevPath)) {
  console.error('usage: record-validation.mjs --simdev PATH');
  process.exit(2);
}

// ---- cases ------------------------------------------------------------------
// Base forms (initial values of src/tech/defs.ts) and per-field probes.
const base = {
  cv: { E_start_mV: '0', E_v1_mV: '500', E_v2_mV: '-500', E_step_mV: '10', rate_mV_s: '100', cycles: '1' },
  lsv: { E_start_mV: '-500', E_end_mV: '500', E_step_mV: '10', rate_mV_s: '100' },
  dpv: { E_start_mV: '-200', E_end_mV: '400', E_step_mV: '5', E_pulse_mV: '50', t_pulse_ms: '50', t_period_ms: '200' },
  swv: { E_start_mV: '-200', E_end_mV: '400', E_step_mV: '5', E_amp_mV: '25', f_Hz: '25' },
  ca: { E_mV: '200', t_ms: '5000', dt_ms: '100' },
  ocp: { t_ms: '10000', dt_ms: '100' },
  eis: { f_start_Hz: '100000', f_end_Hz: '1', ppd: '10', E_dc_mV: '0', E_ac_mV: '10' },
};
const probes = {
  E_start_mV: ['-1000', '1000', '-1000.001', '1000.5', '999.9'],
  E_end_mV: ['-1000', '1000', '1000.1', '0', '-200'],
  E_v1_mV: ['0', '1000', '1001', '-1000'],
  E_v2_mV: ['-1000', '-1000.01', '500', '0'],
  E_step_mV: ['0.538', '0.537', '100', '100.01', '0.6', '1'],
  rate_mV_s: ['0.001', '0.0009', '100000', '100001', '5000', '5001', '0.1', '0.0167'],
  cycles: ['1', '100', '101', '0', '2.5', '3'],
  E_pulse_mV: ['250', '-250', '250.1', '0.5', '-0.5', '0.538', '-50', '0'],
  t_pulse_ms: ['2', '1.9', '1000', '1000.1', '198', '199'],
  t_period_ms: ['4', '3.9', '10000', '10001', '52', '51.9', '3000'],
  E_amp_mV: ['0.538', '0.537', '250', '250.1', '800', '801'],
  f_Hz: ['250', '250.1', '0.0084', '0.008', '0.01', '0.001'],
  E_mV: ['1000', '-1000', '1000.1', '100 -100 0', '1 2 3 4 5 6 7 8', '1 2 3 4 5 6 7 8 9'],
  t_ms: ['100', '99', '86400000', '86400001', '1000 1000', '2', '1'],
  dt_ms: ['2', '1.9', '60000', '60001', '5000', '5001', '10000'],
  I_max_nA: ['1', '0.9', '3000000', '3000001', '654545', '654546', '720000', '720001'],
  f_start_Hz: ['0.1', '0.09', '200000', '200001', '1', '10'],
  f_end_Hz: ['0.1', '0.099', '200000', '200000.1', '100000', '0.5'],
  ppd: ['1', '50', '51', '0', '2.5', '25', '26', '11', '12'],
  E_dc_mV: ['1000', '-1000', '1000.1', '900', '-858', '-859', '985'],
  E_ac_mV: ['1', '0.99', '100', '100.1', '70', '71', '10.6', '10.7'],
  we: ['se0', 'de0'],
  t_equil_ms: ['0', '600000', '600001', '1000'],
};

// Deterministic pseudo-random numbers.
let seed = 20261214;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const cases = [];
const add = (tech, values) => cases.push({ tech, values });
for (const [tech, b] of Object.entries(base)) {
  add(tech, { ...b });
  const keys = [...Object.keys(b), 'I_max_nA'];
  if (tech === 'cv') keys.push('E_end_mV');
  if (tech === 'eis') keys.push('we', 't_equil_ms');
  if (tech === 'ocp') keys.pop(); // ocp has no I_max_nA
  for (const k of keys) for (const v of probes[k] ?? []) add(tech, { ...b, [k]: v });
  // Pairs: two probes at once, random.
  for (let n = 0; n < 40; n++) {
    const k1 = pick(keys);
    const k2 = pick(keys);
    add(tech, { ...b, [k1]: pick(probes[k1]), [k2]: pick(probes[k2]) });
  }
}
// Cross rules from tech.c.
add('ca', { E_mV: '100 -100', t_ms: '1000', dt_ms: '10' });
add('ca', { E_mV: '100', t_ms: '50 60', dt_ms: '10' });
add('ca', { E_mV: '1 2', t_ms: '43200000 43200001', dt_ms: '60000' });
add('cv', { E_start_mV: '0', E_v1_mV: '0', E_v2_mV: '0', E_step_mV: '1', rate_mV_s: '10' });
add('lsv', { E_start_mV: '100', E_end_mV: '100', E_step_mV: '1', rate_mV_s: '10' });
add('cv', { E_start_mV: '-1000', E_v1_mV: '1000', E_v2_mV: '-1000', E_step_mV: '0.538', rate_mV_s: '0.01', cycles: '100' });
add('swv', { E_start_mV: '-1000', E_end_mV: '1000', E_step_mV: '0.538', E_amp_mV: '1', f_Hz: '0.01' });
add('ocp', { t_ms: '50', dt_ms: '100' });
add('eis', { f_start_Hz: '200000', f_end_Hz: '0.1', ppd: '20' });
add('eis', { f_start_Hz: '200000', f_end_Hz: '0.1', ppd: '19' });
add('eis', { f_start_Hz: '1000', f_end_Hz: '1000' });
add('eis', { f_start_Hz: '100000', f_end_Hz: '1', we: 'de0', I_max_nA: '700000' });

// Form values -> protocol parameters, as src/tech/validate.ts sends them.
function toParams(values) {
  const p = {};
  for (const [k, v] of Object.entries(values)) {
    if (k === 'we') p[k] = v;
    else if ((k === 'E_mV' || k === 't_ms') && values.E_mV !== undefined) {
      const list = v.trim().split(/\s+/).map(Number);
      p[k] = list.length === 1 ? list[0] : list;
    } else p[k] = Number(v);
  }
  return p;
}

// ---- run ----------------------------------------------------------------------
const proc = spawn(simdevPath, ['--speed', '1000'], { stdio: ['pipe', 'pipe', 'inherit'] });
const waiters = new Map();
createInterface({ input: proc.stdout }).on('line', (line) => {
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    return;
  }
  if (typeof m.id === 'number' && waiters.has(m.id)) waiters.get(m.id)(m);
});
let nextId = 1;
const send = (cmd, params = {}) => {
  const id = nextId++;
  const line = JSON.stringify({ type: 'cmd', id, cmd, ...params });
  if (Buffer.byteLength(line) > 255) throw new Error(`line too long: ${line}`);
  proc.stdin.write(line + '\n');
  return id;
};
// Resolves with the first ack/err, then keeps the waiter for later lines.
const waitFor = (id, pred) =>
  new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error(`timeout id ${id}`)), 10_000);
    waiters.set(id, (m) => {
      if (pred(m)) {
        clearTimeout(timer);
        waiters.delete(id);
        res(m);
      }
    });
  });

await new Promise((r) => setTimeout(r, 200));
const out = [];
for (const c of cases) {
  const id = send(c.tech, toParams(c.values));
  const ans = await waitFor(id, (m) => m.type === 'ack' || m.type === 'err');
  if (ans.type === 'ack') {
    const done = waitFor(id, (m) => m.type === 'done');
    const abortId = send('abort');
    await Promise.all([done.catch(() => {}), waitFor(abortId, (m) => m.type === 'ack')]);
    out.push({ ...c, result: { type: 'ack', n_points: ans.n_points, duration_ms: ans.duration_ms } });
  } else {
    out.push({ ...c, result: { type: 'err', code: ans.code, param: ans.param, msg: ans.msg } });
  }
}
proc.stdin.end();
const file = resolve('tests/fixtures/validation.json');
writeFileSync(file, JSON.stringify({ _comment: 'Answers of simdev to technique parameters. Re-record: node tools/record-validation.mjs --simdev PATH', cases: out }, null, 1) + '\n');
const acks = out.filter((c) => c.result.type === 'ack').length;
console.log(`${out.length} cases (${acks} accepted, ${out.length - acks} rejected) -> ${file}`);
