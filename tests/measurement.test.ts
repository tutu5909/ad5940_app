import { describe, expect, it } from 'vitest';
import { fmtCurrent, fmtDuration, fmtOhm, fmtSig } from '../src/format';
import { Measurement } from '../src/tech/measurement';
import { currentUnit, minMax, padRange } from '../src/ui/plots';
import { runStatus } from '../src/ui/techPanel';
import { replay } from './replay';

describe('Measurement', () => {
  it('stores points in columns with t in seconds and ovl as 0/1', () => {
    const m = new Measurement('cv', {}, null);
    m.setAck({ type: 'ack', n_points: 3 });
    m.addPoint({ type: 'pt', n: 0, t_us: 100000, E_mV: -199.85, I_nA: -19913.213 });
    m.addPoint({ type: 'pt', n: 1, t_us: 200000, E_mV: 0, I_nA: 5, ovl: true });
    expect(m.cols.t_s).toEqual([0.1, 0.2]);
    expect(m.cols.ovl).toEqual([0, 1]);
    expect(m.nOvl).toBe(1);
    expect(m.planned).toBe(3);
    expect(m.state).toBe('running');
  });

  it('keeps unknown numeric fields of a newer firmware, padded with NaN', () => {
    const m = new Measurement('lsv', {}, null);
    m.addPoint({ type: 'pt', t_us: 0, E_mV: 0, I_nA: 1 });
    m.addPoint({ type: 'pt', t_us: 1, E_mV: 1, I_nA: 2, T_C: 25 });
    m.addPoint({ type: 'pt', t_us: 2, E_mV: 2 });
    expect(m.cols.T_C).toEqual([NaN, 25, NaN]);
    expect(m.cols.I_nA).toEqual([1, 2, NaN]);
    expect(new Set(Object.values(m.cols).map((c) => c.length))).toEqual(new Set([3]));
  });

  it('fills from a recorded EIS session', async () => {
    const r = await replay('eis_randles');
    const eis = r.results[1]!;
    const m = new Measurement('eis', eis.step.params ?? {}, null);
    m.setAck(eis.ack!);
    for (const p of eis.lines) m.addPoint(p);
    m.finish(eis.long!);
    expect(m.length).toBe(eis.ack!.n_points);
    expect(m.cols.Zmag_ohm!.every(Number.isFinite)).toBe(true);
    expect(m.outcome).toBe('ok');
  });
});

describe('run status text', () => {
  it('follows the state of the measurement', () => {
    expect(runStatus(null)).toBe('Ready.');
    const m = new Measurement('ca', {}, null);
    expect(runStatus(m)).toBe('Starting…');
    m.setAck({ type: 'ack', n_points: 10, duration_ms: 1000 });
    m.addPoint({ type: 'pt', t_us: 0, E_mV: 1, I_nA: 1 });
    expect(runStatus(m, 500, 0)).toBe('Measuring: 1 / 10 points · 500 ms / 1.00 s');
    m.finish(null, 'rejected', 'bad_param (E_mV)');
    expect(runStatus(m)).toBe('The device rejected the parameters: bad_param (E_mV)');
  });

  it('says EIS calibrates on RCAL before the first point', () => {
    const m = new Measurement('eis', {}, null);
    m.setAck({ type: 'ack', n_points: 11, duration_ms: 41468 });
    expect(runStatus(m)).toMatch(/RCAL.*20\.7 s/);
  });
});

describe('format', () => {
  it('durations', () => {
    expect(fmtDuration(850)).toBe('850 ms');
    expect(fmtDuration(2100)).toBe('2.10 s');
    expect(fmtDuration(20100)).toBe('20.1 s');
    expect(fmtDuration(125_000)).toBe('2 min 05 s');
    expect(fmtDuration(3_720_000)).toBe('1 h 02 min');
    expect(fmtDuration(NaN)).toBe('?');
  });

  it('currents and resistances', () => {
    expect(fmtCurrent(150000)).toBe('150 µA');
    expect(fmtCurrent(1757)).toBe('1.76 µA');
    expect(fmtCurrent(820)).toBe('820 nA');
    expect(fmtCurrent(3e6)).toBe('3 mA');
    expect(fmtOhm(512000)).toBe('512 kΩ');
    expect(fmtOhm(200)).toBe('200 Ω');
    expect(fmtSig(0.012345)).toBe('0.0123');
  });
});

describe('plot helpers', () => {
  it('picks the current unit', () => {
    expect(currentUnit(500).unit).toBe('nA');
    expect(currentUnit(50000)).toEqual({ unit: 'µA', div: 1e3 });
    expect(currentUnit(2e6).unit).toBe('mA');
  });

  it('pads ranges and survives flat or empty data', () => {
    expect(padRange(0, 100)).toEqual([-5, 105]);
    expect(padRange(200, 200, 10)).toEqual([190, 210]);
    expect(padRange(Infinity, -Infinity, 1)).toEqual([-1, 1]);
    expect(minMax([3, NaN, -2, 7])).toEqual([-2, 7]);
  });
});
