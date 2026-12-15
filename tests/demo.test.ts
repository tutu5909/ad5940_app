/**
 * The demo device against the SIM firmware: the same commands as in the
 * sessions recorded from simdev must give the same answers (with tolerances
 * for timing and float rounding), and every technique parameter set of
 * validation.json the same accept/reject.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DemoDevice, fx, parseFlat } from '../src/demo/device';
import { cellImpedance, lpdacQuantize, Rng, SIM_RNG_SEED } from '../src/demo/model';
import { eisDftTimeUs, eisPointHz, parseTech, type DemoTech } from '../src/demo/plan';
import { DemoTransport } from '../src/demo/transport';
import { DeviceClient } from '../src/proto/client';
import { FIXTURES, readSession } from './replay';

type Obj = Record<string, unknown>;

/** Run a fresh demo device through the ">>" lines of a recorded session. */
function replayDemo(name: string): { expected: Obj[]; got: Obj[] } {
  const text = readFileSync(resolve(FIXTURES, `${name}.session`), 'utf8');
  const cell = /--cell (\w+)/.exec(text)?.[1] as 'r10k' | 'randles' | undefined;
  const items = readSession(name);
  const dev = new DemoDevice({ cell: cell ?? 'r10k' });
  const got: Obj[] = [];
  dev.onLine = (l) => got.push(JSON.parse(l) as Obj);
  let t = 0;
  dev.open(t);
  const expected: Obj[] = [];
  let want = 0; // lines expected so far
  const runUntil = (n: number): void => {
    while (got.length < n) {
      const due = dev.nextDue();
      if (due === null) break;
      t = Math.max(t, due);
      dev.poll(t);
    }
  };
  for (const it of items) {
    if (it.dir === '<<') {
      expected.push(JSON.parse(it.line) as Obj);
      want++;
      continue;
    }
    runUntil(want);
    t += 1000;
    dev.input(it.line, t);
  }
  runUntil(want);
  return { expected, got };
}

// Fields that differ between simdev and the demo by design or by timing.
const SKIP = new Set(['uptime_ms', 'late_max_us', 'board', 'git', 'serial']);
// Absolute tolerances: currents (float32 cell model), self-test and calibration noise.
const TOL: Record<string, number> = { I_nA: 0.02, I1_nA: 0.02, I2_nA: 0.02, value: 0.11, cal_ohm: 0.002, dev_pct: 0.011 };

function compare(e: Obj, g: Obj, where: string): void {
  expect(Object.keys(g).sort(), `${where} keys`).toEqual(Object.keys(e).sort());
  for (const [k, ev] of Object.entries(e)) {
    if (SKIP.has(k)) continue;
    const gv = g[k];
    if (typeof ev === 'number' && typeof gv === 'number') {
      if (k === 't_us' && e.cmd === 'eis') {
        // simdev starts each DFT when it polls (late by up to a poll period
        // times --speed); the demo when the one before ends.
        expect(gv, `${where} ${k}`).toBeLessThanOrEqual(ev);
      } else if (k in TOL) expect(Math.abs(gv - ev), `${where} ${k}: ${gv} vs ${ev}`).toBeLessThanOrEqual(TOL[k]!);
      else if (['Zre_ohm', 'Zim_ohm', 'Zmag_ohm', 'phase_deg'].includes(k)) expect(Math.abs(gv - ev), `${where} ${k}: ${gv} vs ${ev}`).toBeLessThanOrEqual(0.002 * Math.abs(e.Zmag_ohm as number) + 0.01);
      else expect(gv, `${where} ${k}`).toBe(ev);
    } else expect(gv, `${where} ${k}`).toEqual(ev);
  }
}

describe('demo device vs recorded SIM sessions', () => {
  for (const name of ['basic', 'errors', 'techniques_r10k', 'cv_r10k', 'eis_randles', 'cal', 'abort_ca']) {
    it(name, () => {
      const { expected, got } = replayDemo(name);
      expect(got.length, 'number of lines').toBe(expected.length);
      expected.forEach((e, i) => compare(e, got[i]!, `${name} line ${i} (${String(e.type)} ${String(e.cmd ?? '')})`));
    });
  }
});

it('EIS: the last point ends at the planned duration', () => {
  const dev = new DemoDevice({ cell: 'randles' });
  const out: Obj[] = [];
  dev.onLine = (l) => out.push(JSON.parse(l) as Obj);
  dev.input('{"type":"cmd","id":1,"cmd":"eis","f_start_Hz":100000,"f_end_Hz":1,"ppd":3}', 0);
  let t = 0;
  for (let due = dev.nextDue(); due !== null; due = dev.nextDue()) dev.poll((t = due));
  const pts = out.filter((o) => o.type === 'pt');
  expect(pts).toHaveLength(16);
  const ack = out[0]!;
  expect(Math.ceil(Number(pts[15]!.t_us) / 1000)).toBe(ack.duration_ms);
  expect(t).toBe(pts[15]!.t_us);
  expect(out[out.length - 1]).toMatchObject({ type: 'done', status: 'ok', n: 16, n_ovl: 0 });
});

describe('demo parameter checks vs validation.json', () => {
  interface Case {
    tech: DemoTech;
    values: Record<string, string>;
    result: { type: string; code?: string; param?: string; msg?: string; n_points?: number; duration_ms?: number };
  }
  const cases = (JSON.parse(readFileSync(resolve(FIXTURES, 'validation.json'), 'utf8')) as { cases: Case[] }).cases;
  // As tools/record-validation.mjs sends the forms.
  const toParams = (values: Record<string, string>): Obj => {
    const p: Obj = {};
    for (const [k, v] of Object.entries(values)) {
      if (k === 'we') p[k] = v;
      else if ((k === 'E_mV' || k === 't_ms') && values.E_mV !== undefined) {
        const list = v.trim().split(/\s+/).map(Number);
        p[k] = list.length === 1 ? list[0] : list;
      } else p[k] = Number(v);
    }
    return p;
  };
  it(`all ${cases.length} cases`, () => {
    let checked = 0;
    for (const c of cases) {
      const dev = new DemoDevice();
      const out: Obj[] = [];
      dev.onLine = (l) => out.push(JSON.parse(l) as Obj);
      dev.input(JSON.stringify({ type: 'cmd', id: 1, cmd: c.tech, ...toParams(c.values) }), 0);
      const r = out[0]!;
      const label = `${c.tech} ${JSON.stringify(c.values)}`;
      expect(r.type, label).toBe(c.result.type);
      if (c.result.type === 'ack') {
        expect(r.n_points, label).toBe(c.result.n_points);
        expect(r.duration_ms, label).toBe(c.result.duration_ms);
      } else {
        expect(r.code, label).toBe(c.result.code);
        expect(r.param, label).toBe(c.result.param);
        if (c.result.msg !== undefined) expect(r.msg, label).toBe(c.result.msg);
      }
      checked++;
    }
    expect(checked).toBe(cases.length);
  });
});

describe('demo model', () => {
  it('LPDAC grid as lpdac.c', () => {
    expect(lpdacQuantize(0)).toBe(0);
    expect(lpdacQuantize(-200_000)).toBe(-199_853); // -199.85 mV in the recordings
    expect(lpdacQuantize(100_000)).toBe(99_927);
  });

  it('noise generator is reproducible and about unit variance', () => {
    const a = new Rng(SIM_RNG_SEED);
    const b = new Rng(SIM_RNG_SEED);
    let s = 0;
    let s2 = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const x = a.gauss();
      expect(b.gauss()).toBe(x);
      s += x;
      s2 += x * x;
    }
    expect(Math.abs(s / n)).toBeLessThan(0.03);
    expect(Math.abs(s2 / n - 1)).toBeLessThan(0.05);
  });

  it('Randles impedance limits', () => {
    expect(cellImpedance('randles', 1e-6)[0]).toBeCloseTo(10100, 0);
    expect(cellImpedance('randles', 1e7)[0]).toBeCloseTo(100, 0);
    expect(cellImpedance('r10k', 1000)).toEqual([10000, 0]);
  });

  it('EIS generator frequencies and DFT times', () => {
    expect(eisPointHz(100000)).toBeCloseTo(99999.9922, 3);
    expect(eisDftTimeUs(100000)).toBeGreaterThan(2000);
  });

  it('technique plans: ranges, settling warning, low accuracy', () => {
    const p = parseTech('ca', { E_mV: 100, t_ms: 1000, dt_ms: 100, I_max_nA: 3_000_000 });
    expect(p.rtia_ohm).toBe(200);
    const dev = new DemoDevice();
    const out: Obj[] = [];
    dev.onLine = (l) => out.push(JSON.parse(l) as Obj);
    dev.input('{"type":"cmd","id":1,"cmd":"ca","E_mV":100,"t_ms":1000,"dt_ms":100,"I_max_nA":3000000}', 0);
    expect(out[0]).toMatchObject({ type: 'ack', rtia_ohm: 200, low_accuracy: true });
  });
});

describe('demo protocol details', () => {
  const run = (...lines: string[]): Obj[] => {
    const dev = new DemoDevice();
    const out: Obj[] = [];
    dev.onLine = (l) => out.push(JSON.parse(l) as Obj);
    for (const l of lines) dev.input(l, 0);
    return out;
  };

  it('numbers printed like printf', () => {
    expect(fx(488.28125, 4)).toBe(488.2812);
    expect(fx(-0.125, 2)).toBe(-0.12);
    expect(fx(0.375, 2)).toBe(0.38);
    expect(fx(1.005, 2)).toBe(1); // 1.005 is below the tie in binary
  });

  it('flat JSON like the firmware parser', () => {
    expect(parseFlat('{"a":{"b":1}}')).toBe('nested value');
    expect(parseFlat('{"a":[1,"x"]}')).toBe('bad array');
    expect(parseFlat('{"a":1,"a":2}')).toBe('duplicate key');
    expect(parseFlat('{"a":"x\\"y","b":[1,2]}')).toEqual({ a: 'x"y', b: [1, 2] });
    expect(parseFlat('[1]')).toBe('syntax');
  });

  it('bare words, bad ids, long lines', () => {
    const out = run('status', '{"type":"cmd","id":-1,"cmd":"info"}', `{"type":"cmd","cmd":"info","x":"${'a'.repeat(300)}"}`);
    expect(out[0]).toMatchObject({ type: 'ack', cmd: 'status', state: 'idle' });
    expect(out[0]!.id).toBeUndefined();
    expect(out[1]).toMatchObject({ type: 'err', code: 'bad_request', param: 'id' });
    expect(out[2]).toMatchObject({ type: 'err', code: 'line_too_long' });
  });

  it('aux power and I2C scan', () => {
    const out = run(
      '{"type":"cmd","id":1,"cmd":"i2c_scan"}',
      '{"type":"cmd","id":2,"cmd":"aux_power"}',
      '{"type":"cmd","id":3,"cmd":"aux_power","on":true}',
      '{"type":"cmd","id":4,"cmd":"i2c_scan"}',
    );
    expect(out.map((o) => [o.type, o.code ?? null])).toEqual([
      ['err', 'not_available'],
      ['err', 'bad_param'],
      ['ack', null],
      ['ack', null],
    ]);
    expect(out[3]!.addrs).toEqual([]);
  });

  it('reboot closes the connection after the ack', async () => {
    const dev = new DemoDevice();
    const out: Obj[] = [];
    let closed = '';
    dev.onLine = (l) => out.push(JSON.parse(l) as Obj);
    dev.onClose = (r) => (closed = r);
    dev.input('{"type":"cmd","id":1,"cmd":"reboot"}', 0);
    await Promise.resolve();
    expect(out[0]).toMatchObject({ type: 'ack', cmd: 'reboot' });
    expect(closed).toMatch(/restarted/);
    dev.input('{"type":"cmd","id":2,"cmd":"info"}', 0);
    expect(out).toHaveLength(1);
  });

  it('works through DeviceClient with a fast clock', async () => {
    let now = 0;
    const tr = new DemoTransport({ speed: 1000, now: () => now });
    const client = new DeviceClient(tr);
    await client.open();
    const info = await client.request('info');
    expect(info).toMatchObject({ board: 'demo', sim: true });
    const pts: Obj[] = [];
    const done = client.runLong('lsv', { E_start_mV: -100, E_end_mV: 100, E_step_mV: 10, rate_mV_s: 100 }, { onLine: (p) => { if (p.type === 'pt') pts.push(p); } });
    // The transport polls on timers: let the fake clock run.
    for (let i = 0; i < 200 && pts.length < 21; i++) {
      now += 5;
      await new Promise((r) => setTimeout(r, 1));
    }
    const res = await done;
    expect(res.outcome).toBe('ok');
    expect(pts).toHaveLength(21);
    for (const p of pts) expect(Math.abs(Number(p.I_nA) - (Number(p.E_mV) / 10000) * 1e6)).toBeLessThan(150); // 5 sigma of the noise
    await client.close();
  });
});
