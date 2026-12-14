/**
 * The protocol layer against sessions recorded from the SIM firmware
 * (simdev, ad5940_firmware tools/simdev). Re-record with tools/record-sim.mjs.
 */
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLine, MAX_CMD_LINE_BYTES, byteLength, type Msg } from '../src/proto/protocol';
import { FIXTURES, readSession, replay, sessionDef, type Replayed } from './replay';

/** Device lines are at most 511 characters (PROTOCOL.md, "Transport"). */
const MAX_RX_LINE_CHARS = 511;

function expectClean(r: Replayed): void {
  expect(r.transport.errors).toEqual([]);
  expect(r.transport.rest).toEqual([]);
}

function num(m: Msg, key: string): number {
  const v = m[key];
  if (typeof v !== 'number') throw new Error(`${key} missing in ${JSON.stringify(m)}`);
  return v;
}

const sessionFiles = readdirSync(FIXTURES)
  .filter((f) => f.endsWith('.session'))
  .map((f) => f.replace(/\.session$/, ''));

describe('recorded sessions: format', () => {
  it('has a recording for every script', () => {
    const all = sessionFiles.sort();
    for (const name of all) expect(() => sessionDef(name)).not.toThrow();
    expect(all.length).toBeGreaterThanOrEqual(7);
  });

  it.each(sessionFiles)('%s: every device line is a protocol object within limits', (name) => {
    for (const it of readSession(name)) {
      if (it.dir === '<<') {
        expect(it.line.length).toBeLessThanOrEqual(MAX_RX_LINE_CHARS);
        expect(parseLine(it.line), it.line).not.toBeNull();
      } else {
        expect(byteLength(it.line)).toBeLessThanOrEqual(MAX_CMD_LINE_BYTES);
      }
    }
  });

  it.each(sessionFiles)('%s: replays through DeviceClient line by line', async (name) => {
    const r = await replay(name);
    expectClean(r);
    expect(r.received[0]?.type).toBe('hello');
  });
});

describe('basic', () => {
  it('info, status, selftest, led, abort', async () => {
    const r = await replay('basic');
    expectClean(r);
    const [info, status, selftest, led1, led2, abort] = r.results;
    expect(info!.ack).toMatchObject({ proto: 1, sim: true });
    expect(String(info!.ack!.serial)).toMatch(/^[0-9A-F]{16}$/);
    expect(status!.ack).toMatchObject({ state: 'idle', running: null });
    expect(selftest!.long!.outcome).toBe('ok');
    expect(selftest!.lines.every((m) => m.type === 'st')).toBe(true);
    expect(selftest!.long!.lines.length).toBe(selftest!.lines.length);
    expect(selftest!.long!.done).toMatchObject({ overall: 'PASS', fail: 0 });
    expect(led1!.ack).toMatchObject({ mode: 'blink' });
    expect(led2!.ack).toMatchObject({ mode: 'auto' });
    expect(abort!.ack).toMatchObject({ was_running: false });
    expect(r.client.restarted).toBe(false);
  });
});

describe('errors', () => {
  it('rejects with the code and parameter of the err line', async () => {
    const r = await replay('errors');
    expectClean(r);
    const codes = r.results.filter((s) => s.err).map((s) => [s.err!.code, s.err!.reply?.param]);
    expect(codes).toEqual([
      ['bad_param', 'mode'],
      ['unknown_cmd', undefined],
      ['bad_param', 'E_v1_mV'],
      ['bad_param', 'E_pulse_mV'],
      ['bad_param', 'bogus'],
      ['bad_param', 'no_cell'],
    ]);
    // Answers to raw lines carry no id: only seen by listeners.
    const bad = r.received.filter((m) => m.type === 'err' && m.id === undefined);
    expect(bad.map((m) => m.code)).toEqual(['bad_json', 'bad_json']);
    // The client keeps working afterwards.
    expect(r.results[r.results.length - 1]!.ack).toMatchObject({ cmd: 'info' });
  });
});

describe('cv_r10k', () => {
  it('points follow I = E / 10 kΩ and the CV path', async () => {
    const r = await replay('cv_r10k');
    expectClean(r);
    const cv = r.results[0]!;
    const pts = cv.lines.filter((m) => m.type === 'pt');
    expect(cv.long!.outcome).toBe('ok');
    expect(pts.length).toBe(num(cv.ack!, 'n_points'));
    expect(cv.long!.nPoints).toBe(pts.length);
    expect(num(cv.long!.done!, 'n')).toBe(pts.length);
    pts.forEach((p, i) => expect(p.n).toBe(i));
    for (const p of pts) {
      // HARDWARE.md section 5: R1 = 10 kΩ, so I_nA = E_mV × 100. Noise is 0.02 % of I_fs.
      expect(Math.abs(num(p, 'I_nA') - num(p, 'E_mV') * 100)).toBeLessThan(500);
      expect(Math.abs(num(p, 'E_mV'))).toBeLessThanOrEqual(1000);
    }
    const E = pts.map((p) => num(p, 'E_mV'));
    expect(Math.max(...E)).toBeCloseTo(500, -1);
    expect(Math.min(...E)).toBeCloseTo(-500, -1);
    const t = pts.map((p) => num(p, 't_us'));
    expect(t.every((v, i) => i === 0 || v > t[i - 1]!)).toBe(true);
  });
});

describe('techniques_r10k', () => {
  it('lsv, ca, dpv, swv, ocp: point counts and fields', async () => {
    const r = await replay('techniques_r10k');
    expectClean(r);
    for (const s of r.results) {
      expect(s.long?.outcome, s.step.cmd).toBe('ok');
      expect(s.long!.nPoints).toBe(num(s.ack!, 'n_points'));
    }
    const [lsv, ca, dpv, swv, ocp, caOvl] = r.results;
    expect(lsv!.lines.every((p) => typeof p.I_nA === 'number')).toBe(true);
    // ca: three potential steps of 300 ms, sampled every 50 ms.
    const caE = [...new Set(ca!.lines.map((p) => Math.round(num(p, 'E_mV'))))];
    expect(caE).toEqual([100, -100, 0]);
    // PROTOCOL.md: dpv I = I(pulse) - I(base) = I2 - I1; swv I = I(forward) - I(reverse) = I1 - I2.
    for (const p of dpv!.lines) expect(num(p, 'I_nA')).toBeCloseTo(num(p, 'I2_nA') - num(p, 'I1_nA'), 0);
    for (const p of swv!.lines) expect(num(p, 'I_nA')).toBeCloseTo(num(p, 'I1_nA') - num(p, 'I2_nA'), 0);
    expect(typeof dpv!.ack!.warn).toBe('string');
    // ocp: potential only.
    expect(ocp!.lines.every((p) => p.I_nA === undefined && typeof p.E_mV === 'number')).toBe(true);
    expect(ocp!.ack!.rtia_ohm).toBeUndefined();
    // ca at 900 mV with I_max 1 µA: every point over range.
    expect(caOvl!.long!.done).toMatchObject({ n_ovl: 4 });
    expect(caOvl!.lines.every((p) => p.ovl === true)).toBe(true);
  });
});

function randlesZ(f: number): { re: number; im: number } {
  // HARDWARE.md section 5: Z = 100 + 10k / (1 + j·2π·f·10k·100n).
  const w = 2 * Math.PI * f * 10e3 * 100e-9;
  const d = 1 + w * w;
  return { re: 100 + 10e3 / d, im: (-10e3 * w) / d };
}

describe('eis_randles', () => {
  it('impedance points match the Randles cell and r10k', async () => {
    const r = await replay('eis_randles');
    expectClean(r);
    const [status, eis1, cell, eis2] = r.results;
    expect(status!.ack).toMatchObject({ sim_cell: 'randles' });
    expect(eis1!.long!.outcome).toBe('ok');
    expect(eis1!.lines.length).toBe(num(eis1!.ack!, 'n_points'));
    for (const p of eis1!.lines) {
      const f = num(p, 'f_Hz');
      const z = randlesZ(f);
      const mag = Math.hypot(z.re, z.im);
      // PROTOCOL.md "Tryb SIM": below 2 % from the formula on the Randles cell.
      expect(Math.abs(num(p, 'Zmag_ohm') - mag) / mag).toBeLessThan(0.02);
      expect(num(p, 'Zmag_ohm')).toBeCloseTo(Math.hypot(num(p, 'Zre_ohm'), num(p, 'Zim_ohm')), 0);
      expect(p.E_mV).toBeUndefined();
    }
    // Frequencies go down from 100 kHz to 1 Hz.
    const f = eis1!.lines.map((p) => num(p, 'f_Hz'));
    expect(f.every((v, i) => i === 0 || v < f[i - 1]!)).toBe(true);
    expect(cell!.ack).toMatchObject({ cell: 'r10k' });
    expect(eis2!.ack).toMatchObject({ we: 'de0' });
    expect(num(eis2!.ack!, 'E_dc_mV')).toBeCloseTo(100, 0);
    for (const p of eis2!.lines) expect(Math.abs(num(p, 'Zmag_ohm') - 10e3) / 10e3).toBeLessThan(0.05);
  });
});

describe('abort_ca', () => {
  it('busy during a measurement, abort ends it, queue keeps order', async () => {
    const r = await replay('abort_ca');
    expectClean(r);
    const [ca, status, abort2] = r.results;
    const [selftest, statusBusy, abort] = ca!.side;
    expect(selftest!.err?.code).toBe('busy');
    expect(statusBusy!.ack).toMatchObject({ state: 'busy', running: 'ca' });
    expect(abort!.ack).toMatchObject({ was_running: true });
    expect(ca!.long!.outcome).toBe('aborted');
    expect(ca!.long!.nPoints).toBe(num(ca!.long!.done!, 'n'));
    expect(ca!.long!.nPoints).toBeLessThan(num(ca!.ack!, 'n_points'));
    expect(status!.ack).toMatchObject({ state: 'idle', running: null });
    expect(abort2!.ack).toMatchObject({ was_running: false });
  });
});

describe('cal', () => {
  it('cal_get, cal_rtia (all and one range), cal_clear', async () => {
    const r = await replay('cal');
    expectClean(r);
    const [get1, calAll, get2, calOne, lsv, clear, get3] = r.results;
    expect(get1!.ack).toMatchObject({ source: 'none', reason: 'empty' });
    expect(get1!.lines.length).toBe(26);
    expect(calAll!.lines.length).toBe(num(calAll!.ack!, 'n'));
    expect(calAll!.lines.every((m) => m.type === 'cal' && m.ok === true)).toBe(true);
    expect(calAll!.long!.done).toMatchObject({ status: 'ok', saved: true });
    expect(get2!.ack).toMatchObject({ source: 'flash', n_cal: 26 });
    for (const m of get2!.lines) {
      expect(num(m, 'eff_ohm')).toBeGreaterThan(num(m, 'cal_ohm'));
    }
    expect(get2!.lines.find((m) => m.rtia_ohm === 200)?.low_accuracy).toBe(true);
    expect(calOne!.lines.map((m) => m.rtia_ohm)).toEqual([10000]);
    expect(lsv!.ack).toMatchObject({ cal: true });
    expect(clear!.ack).toMatchObject({ cmd: 'cal_clear' });
    expect(get3!.ack).toMatchObject({ source: 'none' });
  });
});
