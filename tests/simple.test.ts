import { describe, expect, it } from 'vitest';
import { CURRENT_RANGES_nA, fitLine, inSeconds, msToS, ocpBias, rangeLabel, rangeOptions, rangeValue, resistanceOf, secondsVars, sToMs } from '../src/tech/simple';
import { I_MAX_LIMIT_nA } from '../src/tech/defs';

describe('current range list', () => {
  it('labels the ranges', () => {
    expect(CURRENT_RANGES_nA.map((v) => rangeLabel(v))).toEqual(['±1 µA', '±10 µA', '±100 µA', '±1 mA', '±3 mA']);
    expect(rangeLabel(2500, true)).toBe('±2,5 µA');
    expect(rangeLabel(500)).toBe('±500 nA');
  });

  it('stays inside the firmware limit', () => {
    expect(Math.max(...CURRENT_RANGES_nA)).toBe(I_MAX_LIMIT_nA);
  });

  it('maps the typed value to a range; empty is the firmware default', () => {
    expect(rangeValue('')).toBe(100_000);
    expect(rangeValue('1000000')).toBe(1_000_000);
    expect(rangeValue('abc')).toBeNull();
    expect(rangeOptions('')).toEqual([...CURRENT_RANGES_nA]);
    // A value set in the advanced interface is kept as an extra option.
    expect(rangeOptions('50000')).toEqual([1_000, 10_000, 50_000, 100_000, 1_000_000, 3_000_000]);
  });
});

describe('seconds in the simple interface', () => {
  it('knows which fields', () => {
    expect(inSeconds('ca', 't_ms')).toBe(true);
    expect(inSeconds('ocp', 't_ms')).toBe(true);
    expect(inSeconds('eis', 't_equil_ms')).toBe(true);
    expect(inSeconds('ca', 'dt_ms')).toBe(false);
    expect(inSeconds('dpv', 't_pulse_ms')).toBe(false);
  });

  it('converts ms ↔ s, lists too', () => {
    expect(msToS('5000')).toBe('5');
    expect(msToS('5000 10000 1500')).toBe('5 10 1.5');
    expect(msToS('')).toBe('');
    expect(sToMs('1,5')).toBe('1500');
    expect(sToMs('5 10 0.25')).toBe('5000 10000 250');
    expect(sToMs('5; 1,5')).toBe('5000 1500');
    expect(sToMs('0.0015')).toBe('1.5');
    // Not a number: left for validation to mark.
    expect(sToMs('abc')).toBe('abc');
    expect(sToMs(msToS('60000'))).toBe('60000');
  });

  it('shows validation limits in s', () => {
    expect(secondsVars({ min: '2', max: '86400000', unit: 'ms' })).toEqual({ min: '0.002', max: '86400', unit: 's' });
    expect(secondsVars({ min: '1', max: '2', unit: 'mV' })).toEqual({ min: '1', max: '2', unit: 'mV' });
  });
});

describe('resistance from the slope', () => {
  it('fits a line', () => {
    const f = fitLine([0, 1, 2, 3], [1, 3, 5, 7])!;
    expect(f.slope).toBeCloseTo(2);
    expect(f.intercept).toBeCloseTo(1);
    expect(f.r2).toBeCloseTo(1);
    expect(fitLine([1, 1, 1], [1, 2, 3])).toBeNull();
    expect(fitLine([1, 2], [1, 2])).toBeNull();
  });

  it('gives R in Ω from E in mV and I in nA', () => {
    // 10.03 kΩ: I = E / R.
    const E = Array.from({ length: 201 }, (_, i) => -500 + i * 5);
    const I = E.map((e) => (e * 1e6) / 10_030);
    const r = resistanceOf(E, I)!;
    expect(r.R_ohm).toBeCloseTo(10_030, 3);
    expect(r.r2).toBeCloseTo(1, 9);
  });

  it('a curve is not a resistor', () => {
    const E = Array.from({ length: 101 }, (_, i) => -500 + i * 10);
    const I = E.map((e) => Math.sinh(e / 100) * 1000);
    expect(resistanceOf(E, I)!.r2).toBeLessThan(0.999);
  });
});

describe('EIS at OCP bias', () => {
  it('is the mean of the last 2 s, rounded to 1 mV', () => {
    const t = Array.from({ length: 101 }, (_, i) => i * 0.1);
    // Drifts from 0 to 100 mV, then holds 212.4 mV for the last 2 s.
    const E = t.map((s) => (s < 8 ? s * 12.5 : 212.4));
    expect(ocpBias(t, E)).toBe(212);
    expect(ocpBias([], [])).toBeNull();
    expect(ocpBias([0, 0.1], [-0.3, -0.2])).toBe(0);
    expect(Object.is(ocpBias([0, 0.1], [-0.3, -0.2]), -0)).toBe(false);
  });
});
