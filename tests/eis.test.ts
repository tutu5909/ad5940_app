/**
 * EIS analysis (ROADMAP A9): circuits, fit and Lin-KK check against synthetic
 * data with known values and against impedance.py (tools/eis-reference.py).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apexHz, CIRCUITS, CircuitError, cpeCapacitance, impedance, parseCircuit, type CircuitId } from '../src/analysis/circuit';
import { fitCircuit, fitCurve, FitError } from '../src/analysis/eisFit';
import { eigSym, lstsq, solveSpd, uniform } from '../src/analysis/linalg';
import { kkAuto, kkCheck, noiseOf } from '../src/analysis/linKK';
import { spectrumOf, type Spectrum } from '../src/analysis/spectrum';
import { Measurement } from '../src/tech/measurement';
import { replay } from './replay';

interface Case {
  id: CircuitId;
  code: string;
  true: number[];
  noise: number;
  f: number[];
  re: number[];
  im: number[];
  exact_re: number[];
  exact_im: number[];
  fit: number[];
  se: number[];
  kk: { M: number; mu: number; d_re: number[]; d_im: number[] };
}
const ref = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/eis/reference.json'), 'utf8')) as { cases: Case[] };
const specOf = (c: Case): Spectrum => ({ f: c.f, re: c.re, im: c.im, dropped: 0 });

interface Make {
  code: string;
  p: number[];
  f_max?: number;
  f_min?: number;
  ppd?: number;
  noise?: number;
  seed?: number;
  /** Values at time t_s: a sample that changes while it is measured. */
  drift?: (t_s: number) => number[];
}

/** Synthetic spectrum with Gaussian noise; a point takes about 4 periods, so low frequencies are slow. */
function synth({ code, p, f_max = 1e5, f_min = 1, ppd = 10, noise = 0, seed = 1, drift }: Make): Spectrum {
  const c = parseCircuit(code);
  const u = uniform(seed);
  const g = (): number => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  const n = Math.round(Math.log10(f_max / f_min) * ppd) + 1;
  const s: Spectrum = { f: [], re: [], im: [], dropped: 0 };
  let t = 0;
  for (let i = 0; i < n; i++) {
    const f = f_max * 10 ** (-i / ppd);
    t += Math.max(0.05, 4 / f);
    const [re, im] = impedance(c, f, drift ? drift(t) : p);
    const m = Math.hypot(re, im);
    s.f.push(f);
    s.re.push(re + m * noise * g());
    s.im.push(im + m * noise * g());
  }
  return s;
}

const RANDLES = { code: 'R0-p(R1,C1)', p: [100, 10e3, 100e-9] };

describe('linear algebra', () => {
  it('solves least squares, also with a dependent column', () => {
    // y = 2 + 3x, third column = the second
    const xs = [0, 1, 2, 3];
    const A = Float64Array.from(xs.flatMap((x) => [1, x, x]));
    const x = lstsq(A, 4, 3, Float64Array.from(xs.map((v) => 2 + 3 * v)));
    expect(x[0]).toBeCloseTo(2, 12);
    expect(x[1]! + x[2]!).toBeCloseTo(3, 12);
  });
  it('Cholesky and eigenvalues of a 2×2 matrix', () => {
    const S = Float64Array.of(2, 1, 1, 2);
    expect([...solveSpd(S, 2, Float64Array.of(3, 3))!].map((v) => Number(v.toFixed(12)))).toEqual([1, 1]);
    expect([...eigSym(S, 2).values].sort().map((v) => Number(v.toFixed(12)))).toEqual([1, 3]);
    expect(solveSpd(Float64Array.of(1, 2, 2, 1), 2, Float64Array.of(1, 1))).toBeNull();
  });
});

describe('circuits', () => {
  it.each(ref.cases.map((c) => [c.code, c] as const))('impedance of %s equals impedance.py', (_n, c) => {
    const circ = parseCircuit(c.code);
    c.f.forEach((f, i) => {
      const [re, im] = impedance(circ, f, c.true);
      const m = Math.hypot(c.exact_re[i]!, c.exact_im[i]!);
      expect(Math.abs(re - c.exact_re[i]!) / m).toBeLessThan(1e-10);
      expect(Math.abs(im - c.exact_im[i]!) / m).toBeLessThan(1e-10);
    });
  });

  it('ready circuits parse and have a symbol for each parameter', () => {
    for (const c of CIRCUITS) expect(parseCircuit(c.code).params.length, c.id).toBe(c.symbols.length);
  });

  it.each([
    ['', 'empty'],
    ['R0-', 'syntax'],
    ['R0-p(R1,C1', 'syntax'],
    ['p(R1)', 'parallel'],
    ['R0-X1', 'element'],
    ['R0-toString1', 'element'],
    ['R1-p(R1,C1)', 'twice'],
    ['R0)', 'syntax'],
    [Array.from({ length: 13 }, (_, i) => `R${i}`).join('-'), 'tooMany'],
    ['R'.repeat(300), 'tooLong'],
  ])('rejects %j (%s)', (code, key) => {
    try {
      parseCircuit(code);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(CircuitError);
      expect((e as CircuitError).key).toBe(key);
    }
  });

  it('CPE with α = 1 is a capacitor; the top of the arc is the maximum of −Z"', () => {
    expect(cpeCapacitance(5000, 1e-6, 1)).toBeCloseTo(1e-6, 18);
    const s = synth({ code: 'R0-p(R1,CPE1)', p: [10, 5000, 2e-5, 0.8], f_min: 0.1, ppd: 50 });
    const top = s.f[s.im.indexOf(Math.min(...s.im))]!;
    expect(Math.abs(Math.log(apexHz(5000, 2e-5, 0.8) / top))).toBeLessThan(0.03);
  });
});

describe('fit', () => {
  it.each(ref.cases.map((c) => [`${c.id} ${c.code}`, c] as const))('%s: values and errors as impedance.py, true values within 4 σ', (_n, c) => {
    const r = fitCircuit(specOf(c), c.id, c.code);
    r.params.forEach((p, i) => {
      // The same minimum: far closer to impedance.py than the uncertainty (scipy stops a little before it, see below).
      expect(Math.abs(p.value - c.fit[i]!) / c.se[i]!, `${p.name} value`).toBeLessThan(0.1);
      expect(p.se! / c.se[i]!, `${p.name} error`).toBeCloseTo(1, 1);
      expect(Math.abs(p.value - c.true[i]!) / p.se!, `${p.name} true`).toBeLessThan(4);
      expect(p.problem, p.name).toBeNull();
    });
    const circ = parseCircuit(c.code);
    const chi2 = c.f.reduce((a, f, i) => {
      const [re, im] = impedance(circ, f, c.fit);
      return a + ((c.re[i]! - re) ** 2 + (c.im[i]! - im) ** 2) / (c.re[i]! ** 2 + c.im[i]! ** 2);
    }, 0);
    expect(r.chi2).toBeLessThanOrEqual(chi2 * (1 + 1e-9));
    expect(r.rms / c.noise).toBeGreaterThan(0.8);
    expect(r.rms / c.noise).toBeLessThan(1.2);
  });

  it('standard errors match the scatter of repeated measurements', () => {
    const runs = Array.from({ length: 60 }, (_, k) => fitCircuit(synth({ ...RANDLES, noise: 0.01, seed: k + 1 }), 'randles'));
    for (let i = 0; i < 3; i++) {
      const v = runs.map((r) => r.params[i]!.value);
      const mean = v.reduce((a, b) => a + b) / v.length;
      const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1));
      const se = runs.reduce((a, r) => a + r.params[i]!.se!, 0) / runs.length;
      // The scatter of a standard deviation from 60 runs is 9 %.
      expect(sd / se).toBeGreaterThan(0.7);
      expect(sd / se).toBeLessThan(1.35);
    }
  });

  it('simdev Randles cell: 100 Ω, 10 kΩ, 100 nF, consistent data', async () => {
    const r = (await replay('eis_randles')).results.filter((x) => x.step.cmd === 'eis' && x.step.params?.we !== 'de0' && x.long?.outcome === 'ok');
    expect(r.length).toBeGreaterThan(0);
    for (const run of r) {
      const m = new Measurement('eis', {}, null);
      for (const pt of run.lines) m.addPoint(pt);
      const s = spectrumOf(m.cols);
      const fit = fitCircuit(s, 'randles');
      [100, 1e4, 1e-7].forEach((v, i) => expect(Math.abs(fit.params[i]!.value / v - 1), fit.params[i]!.symbol).toBeLessThan(0.01));
      expect(fit.params.every((p) => p.problem === null)).toBe(true);
      expect(kkCheck(s).verdict).toBe('ok');
    }
  });

  it('the same data give the same result', () => {
    const s = synth({ ...RANDLES, noise: 0.01 });
    expect(fitCircuit(s, 'randlesCpe')).toEqual(fitCircuit(s, 'randlesCpe'));
  });

  it('two time constants: the faster one is first', () => {
    const r = fitCircuit(synth({ code: 'R0-p(R1,C1)-p(R2,C2)', p: [50, 4e3, 1e-5, 1e3, 1e-7], f_min: 0.1, noise: 0.003 }), 'twoRc');
    expect(r.params[1]!.value / 1e3).toBeCloseTo(1, 1);
    expect(r.params[3]!.value / 4e3).toBeCloseTo(1, 1);
  });

  it('warns when the data cannot give a value', () => {
    // No diffusion in the data: σ has no effect.
    const noW = fitCircuit(synth({ ...RANDLES, noise: 0.003 }), 'randlesW');
    expect(noW.params.find((p) => p.symbol === 'σ')!.problem).not.toBeNull();
    expect(noW.params.find((p) => p.symbol === 'Rct')!.problem).toBeNull();
    // One semicircle fitted with two.
    const two = fitCircuit(synth({ ...RANDLES, noise: 0.003 }), 'twoRc');
    expect(two.params.filter((p) => p.problem).length).toBeGreaterThanOrEqual(2);
    // Only the start of the semicircle (top at 0.16 Hz, data down to 100 Hz): Rct unknown.
    const cut = fitCircuit(synth({ code: 'R0-p(R1,C1)', p: [100, 1e5, 1e-5], f_min: 100, noise: 0.005 }), 'randles');
    expect(cut.params[1]!.problem).not.toBeNull();
    expect(cut.params[0]!.problem).toBeNull();
    expect(cut.params[2]!.problem).toBeNull();
    // The top just outside the range: a value, but extrapolated.
    const near = fitCircuit(synth({ code: 'R0-p(R1,C1)', p: [100, 1e4, 1e-5], f_min: 3, noise: 0.002 }), 'randles');
    expect(near.params[1]!.problem).toBe('extrapolated');
    expect(near.params[1]!.apex_Hz).toBeCloseTo(1.59, 1);
    // Two resistors in series are one value.
    const rr = fitCircuit(synth({ ...RANDLES, noise: 0.003 }), 'custom', 'R0-R2-p(R1,C1)');
    expect(rr.params.filter((p) => p.name === 'R0' || p.name === 'R2').every((p) => p.problem !== null)).toBe(true);
    expect(rr.params.find((p) => p.name === 'R1')!.problem).toBeNull();
  });

  it('also warns with data without any noise', () => {
    const r = fitCircuit(synth(RANDLES), 'randlesW');
    expect(r.params.find((p) => p.symbol === 'σ')!.problem).not.toBeNull();
  });

  it('refuses too few points', () => {
    const s = synth({ ...RANDLES, f_min: 1e4, ppd: 4 });
    expect(() => fitCircuit(s, 'randles')).toThrow(FitError);
  });

  it('curve through the fitted values', () => {
    const s = synth(RANDLES);
    const z = fitCurve(fitCircuit(s, 'randles'), s.f);
    z.re.forEach((v, i) => expect(v / s.re[i]!).toBeCloseTo(1, 6));
  });
});

describe('Lin-KK', () => {
  it.each(ref.cases.map((c) => [c.code, c] as const))('%s: M, μ and residuals as impedance.py', (_n, c) => {
    const k = kkAuto(specOf(c), false);
    expect(k.M).toBe(c.kk.M);
    expect(k.mu).toBeCloseTo(c.kk.mu, 4);
    k.dRe.forEach((v, i) => expect(v).toBeCloseTo(c.kk.d_re[i]!, 5));
    k.dIm.forEach((v, i) => expect(v).toBeCloseTo(c.kk.d_im[i]!, 5));
  });

  it.each(ref.cases.map((c) => [c.code, c] as const))('%s: stable cells are consistent', (_n, c) => {
    expect(kkCheck(specOf(c)).verdict).toBe('ok');
  });

  it('finds the noise', () => {
    for (const noise of [0.002, 0.01, 0.03]) expect(noiseOf(synth({ ...RANDLES, noise })) / noise).toBeCloseTo(1, 0);
  });

  it('few false alarms: 100 noisy spectra', () => {
    let bad = 0;
    for (let k = 1; k <= 100; k++) if (kkCheck(synth({ ...RANDLES, noise: 0.005, seed: k })).verdict !== 'ok') bad++;
    expect(bad).toBeLessThanOrEqual(3);
  });

  it('a sample that changes during the measurement: inconsistent at low frequencies', () => {
    // Rct doubles in 5 minutes; the fast points do not notice.
    const drift = (t: number): number[] => [100, 5e3 * (1 + t / 300), 2e-5, 0.85];
    const r = kkCheck(synth({ code: 'R0-p(R1,CPE1)', p: [], f_min: 0.1, noise: 0.002, drift }));
    expect(r.verdict).toBe('low');
    expect(r.bound_Hz!).toBeGreaterThan(0.1);
    expect(r.bound_Hz!).toBeLessThan(5);
  });

  it('wrong points at high frequency, and a single wrong point', () => {
    const hi = synth({ ...RANDLES, noise: 0.002 });
    hi.f.forEach((f, i) => (hi.re[i]! *= 1 + 0.3 * (f / 1e5)));
    expect(kkCheck(hi).verdict).toBe('high');
    const one = synth({ ...RANDLES, noise: 0.002 });
    one.re[20]! *= 1.1;
    const r = kkCheck(one);
    expect(r.verdict).toBe('outliers');
    expect(r.outliers_Hz).toEqual([one.f[20]]);
  });

  it('says when the data are too few or too noisy', () => {
    expect(kkCheck(synth({ ...RANDLES, f_min: 1e4, ppd: 5 })).verdict).toBe('tooFew');
    expect(kkCheck(synth({ ...RANDLES, noise: 0.03 })).verdict).toBe('noisy');
  });
});

describe('spectrumOf', () => {
  it('sorts, drops points over the range or without a value, keeps the range', () => {
    const cols = { f_Hz: [1, 10, 100, 1000, 0], Zre_ohm: [4, 3, NaN, 1, 1], Zim_ohm: [-1, -1, -1, -1, -1], ovl: [0, 0, 0, 1, 0] };
    expect(spectrumOf(cols)).toEqual({ f: [10, 1], re: [3, 4], im: [-1, -1], dropped: 3 });
    expect(spectrumOf(cols, { min_Hz: 5, max_Hz: null }).f).toEqual([10]);
  });
});
