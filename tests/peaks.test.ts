/**
 * Peaks and the calibration line (ROADMAP A10) on data with a known result:
 * tests/fixtures/peaks/reference.json, made by tools/peaks-reference.py.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { calibrate } from '../src/analysis/calibration';
import { analysePeaks, type PeakAnalysis } from '../src/analysis/peakAnalysis';
import { findPeaks, lowerHull, sweepsOf, type Peak } from '../src/analysis/peaks';
import { readAnalysis } from '../src/analysis/result';
import { runTask } from '../src/analysis/worker';
import { parseCsv } from '../src/files/csv';

interface Curve {
  E: number[];
  I: number[];
  t_s?: number[];
}
interface Cv extends Curve {
  E_first: number;
  E_back: number;
}
interface Pulse extends Curve {
  peaks: { E: number; height: number; area: number }[];
}
const ref = JSON.parse(readFileSync(new URL('./fixtures/peaks/reference.json', import.meta.url), 'utf8')) as {
  cv_reversible: Cv;
  cv_reduction_first: Cv;
  cv_surface: Curve & { Epa: number; Epc: number; ip: number; charge_nC: number };
  dpv: Pulse;
  dpv_reduction: Pulse;
  dpv_overlap: Pulse;
  swv: Pulse;
  swv_bent: Pulse;
  calibration: Record<string, number> & { x: number[]; y: number[] };
};
const cols = (c: Curve): Record<string, number[]> => ({ E_mV: c.E, I_nA: c.I, ...(c.t_s ? { t_s: c.t_s } : {}) });

/** Repeatable noise, σ = 1 (Box–Muller on mulberry32). */
function noise(seed: number): () => number {
  let a = seed >>> 0;
  const u = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
/** 0 → hi → lo → 0 in steps. */
function triangle(points: number[], step: number): number[] {
  const out = [points[0]!];
  for (let k = 1; k < points.length; k++) {
    const [a, b] = [points[k - 1]!, points[k]!];
    const n = Math.round(Math.abs(b - a) / step);
    for (let i = 1; i <= n; i++) out.push(a + ((b - a) * i) / n);
  }
  return out;
}
/** |x − want| within part (relative). */
function near(x: number, want: number, part: number): void {
  expect(Math.abs(x - want), `${x} against ${want}`).toBeLessThanOrEqual(Math.abs(want) * part);
}

describe('CV of a dissolved couple (Nicholson, Shain)', () => {
  it('oxidation first: Epa, Epc, ΔEp = 58 mV, E½, both ratios about 1', () => {
    const c = ref.cv_reversible;
    const r = findPeaks('cv', cols(c));
    expect(r.peaks.map((p) => [p.dir, p.base, p.edge])).toEqual([[1, 'tangent', false], [-1, 'tangent', false]]);
    const [a, k] = r.peaks as [Peak, Peak];
    expect(Math.abs(a.E_mV - c.E_first)).toBeLessThan(2);
    expect(Math.abs(k.E_mV - c.E_back)).toBeLessThan(2);
    near(a.height_nA, 30000, 0.03);
    const [p] = r.pairs;
    expect(p!.anodicFirst).toBe(true);
    expect(Math.abs(p!.dE_mV - (c.E_first - c.E_back))).toBeLessThan(3);
    expect(Math.abs(p!.E_half_mV - 230)).toBeLessThan(2);
    near(p!.ratio, 1, 0.05);
    near(p!.nicholson!, 1, 0.08);
  });

  it('reduction first: the same mirrored', () => {
    const c = ref.cv_reduction_first;
    const r = findPeaks('cv', cols(c));
    expect(r.peaks.map((p) => p.dir)).toEqual([-1, 1]);
    expect(Math.abs(r.peaks[0]!.E_mV - c.E_first)).toBeLessThan(2);
    expect(Math.abs(r.peaks[1]!.E_mV - c.E_back)).toBeLessThan(2);
    near(r.peaks[0]!.height_nA, -30000, 0.03);
    const [p] = r.pairs;
    expect(p!.anodicFirst).toBe(false);
    expect(Math.abs(p!.E_half_mV - 100)).toBeLessThan(2);
    near(p!.ratio, 1, 0.05);
    near(p!.nicholson!, 1, 0.08);
  });

  it('steps of 5 and 10 mV give the same peaks within the step', () => {
    for (const k of [2, 5]) {
      const c = ref.cv_reversible;
      const cut = (a: number[]): number[] => a.filter((_, i) => i % k === 0);
      const r = findPeaks('cv', { E_mV: cut(c.E), I_nA: cut(c.I), t_s: cut(c.t_s!) });
      expect(r.peaks.length).toBe(2);
      expect(Math.abs(r.peaks[0]!.E_mV - c.E_first)).toBeLessThan(4);
      near(r.peaks[0]!.height_nA, 30000, 0.05);
      near(r.pairs[0]!.ratio, 1, 0.07);
    }
  });
});

it('CV of a layer on the electrode (Laviron): straight baseline, height and charge', () => {
  const c = ref.cv_surface;
  const r = findPeaks('cv', cols(c));
  expect(r.peaks.map((p) => [p.dir, p.base])).toEqual([[1, 'chord'], [-1, 'chord']]);
  const [a, k] = r.peaks as [Peak, Peak];
  expect(Math.abs(a.E_mV - c.Epa)).toBeLessThan(1.5);
  expect(Math.abs(k.E_mV - c.Epc)).toBeLessThan(1.5);
  for (const p of [a, k]) {
    near(p.height_nA, p.dir * c.ip, 0.02);
    near(p.charge_nC!, p.dir * c.charge_nC, 0.02);
    // Constant scan rate: charge = area / rate.
    near(p.charge_nC!, p.area_nAmV / 100, 0.001);
  }
  near(r.pairs[0]!.ratio, 1, 0.02);
  expect(r.pairs[0]!.nicholson).toBeNull();
});

describe('DPV and SWV', () => {
  const check = (c: Pulse, tech: 'dpv' | 'swv', dE: number, dh: number, dA: number): void => {
    const r = findPeaks(tech, cols(c));
    expect(r.peaks.length).toBe(c.peaks.length);
    expect(r.pairs).toEqual([]);
    const sorted = [...r.peaks].sort((a, b) => a.E_mV - b.E_mV);
    c.peaks.forEach((want, i) => {
      const p = sorted[i]!;
      expect(p.base).toBe('chord');
      expect(p.charge_nC).toBeNull();
      expect(Math.abs(p.E_mV - want.E)).toBeLessThan(dE);
      near(p.height_nA, want.height, dh);
      near(p.area_nAmV, want.area, dA);
    });
  };
  it('two peaks on a sloping background', () => check(ref.dpv, 'dpv', 2, 0.04, 0.09));
  it('a reduction: negative height and area', () => check(ref.dpv_reduction, 'dpv', 1, 0.02, 0.03));
  it('a weak SWV peak', () => check(ref.swv, 'swv', 4, 0.05, 0.12));
  it('two overlapping peaks share a line and split at the valley', () => {
    check(ref.dpv_overlap, 'dpv', 8, 0.07, 0.08);
    const [a, b] = findPeaks('dpv', cols(ref.dpv_overlap)).peaks as [Peak, Peak];
    expect([a.a_mV, a.b_mV]).toEqual([b.a_mV, b.b_mV]);
    expect(a.cut![1]).toBe(b.cut![0]);
  });
  it('a weak peak on a strongly bent background: found at the right place, too low (GUIDE says so)', () => {
    const [p] = findPeaks('swv', cols(ref.swv_bent)).peaks;
    expect(Math.abs(p!.E_mV - 200)).toBeLessThan(4);
    expect(p!.height_nA).toBeGreaterThan(28);
    expect(p!.height_nA).toBeLessThan(40);
  });
});

it('noise does not make a peak higher: 100 curves, height 30 σ, both directions, sloping background', () => {
  const E = triangle([-300, 500], 5);
  let sum = 0;
  for (let k = 0; k < 100; k++) {
    const g = noise(500 + k);
    const Ep = 50 + 100 * Math.sin(k);
    const sign = k % 2 ? 1 : -1;
    const I = E.map((e) => 500 + ((k % 7) - 3) * 2 * e + sign * 1000 * Math.exp(-4 * Math.LN2 * ((e - Ep) / 90) ** 2) + 33 * g());
    const { peaks } = findPeaks('dpv', { E_mV: E, I_nA: I });
    expect(peaks.map((p) => p.dir), `curve ${k}`).toEqual([sign]);
    expect(Math.abs(peaks[0]!.E_mV - Ep)).toBeLessThan(15);
    sum += Math.abs(peaks[0]!.height_nA);
  }
  near(sum / 100, 1000, 0.025);
});

describe('no peaks where there are none', () => {
  const file = (f: string): ReturnType<typeof parseCsv> => parseCsv(readFileSync(new URL(`./fixtures/potctl/${f}.csv`, import.meta.url), 'utf8'));
  it('a 10 kΩ resistor (simdev)', () => {
    expect(findPeaks('cv', file('cv_r10k').cols).peaks).toEqual([]);
    expect(findPeaks('dpv', file('dpv_r10k').cols).peaks).toEqual([]);
  });

  it('noise, a line, an RC cell and the decomposition of the solvent, 200 curves each', () => {
    const E = triangle([0, 600, -600, 0], 2);
    const up = triangle([-200, 600], 5);
    const shapes: Record<string, (e: number, d: number) => number> = {
      flat: () => 0,
      line: (e) => 5 * e,
      rc: (e, d) => 300 * d + 0.1 * e,
      solvent: (e) => 3000 * Math.exp((e - 600) / 60) - 3000 * Math.exp((-600 - e) / 60),
    };
    const wrong: Record<string, number> = {};
    for (const [name, f] of Object.entries(shapes)) {
      for (let s = 0; s < 200; s++) {
        const g = noise(1000 + s);
        const cv = E.map((e, i) => f(e, i <= 300 || i > 900 ? 1 : -1) + 20 * g());
        const dp = up.map((e) => f(e, 1) + 20 * g());
        if (findPeaks('cv', { E_mV: E, I_nA: cv }).peaks.length + findPeaks('dpv', { E_mV: up, I_nA: dp }).peaks.length > 0) wrong[name] = (wrong[name] ?? 0) + 1;
      }
    }
    expect(wrong).toEqual({});
  });

  it('too few points or none', () => {
    expect(findPeaks('cv', { E_mV: [], I_nA: [] })).toMatchObject({ peaks: [], pairs: [], cycle: 1, cycles: 1, sweeps: [] });
    expect(findPeaks('dpv', { E_mV: [0, 5, 10], I_nA: [0, 5, 0] }).peaks).toEqual([]);
    expect(findPeaks('dpv', { E_mV: Array(20).fill(100), I_nA: Array(20).fill(1) }).peaks).toEqual([]);
  });
});

describe('sweeps and cycles', () => {
  it('splits at the turning points, a noisy potential does not split', () => {
    const E = triangle([0, 50, -50, 0], 5);
    const s = sweepsOf(E, E, E);
    expect(s.map((v) => [v.dir, v.E[0], v.E[v.E.length - 1]])).toEqual([[1, 0, 50], [-1, 45, -50], [1, -45, 0]]);
    expect(s.reduce((n, v) => n + v.E.length, 0)).toBe(E.length);
    const g = noise(5);
    expect(sweepsOf(E.map((e) => e + 0.3 * g()), E, E).length).toBe(3);
  });

  it('takes the last cycle, or the one asked for', () => {
    // Two cycles, the second at half the height.
    const c = ref.cv_reversible;
    const E = [...c.E, ...c.E.slice(1)];
    const I = [...c.I, ...c.I.slice(1).map((v) => v / 2)];
    const t = E.map((_, i) => i * 0.04);
    const two = findPeaks('cv', { E_mV: E, I_nA: I, t_s: t });
    expect([two.cycle, two.cycles]).toEqual([2, 2]);
    const one = findPeaks('cv', { E_mV: E, I_nA: I, t_s: t }, { cycle: 1 });
    expect([one.cycle, one.cycles]).toEqual([1, 2]);
    near(one.peaks[0]!.height_nA, 30000, 0.03);
    near(two.peaks[0]!.height_nA, 15000, 0.06);
    expect(two.peaks.length).toBe(2);
  });

  it('leaves out points over the range or without a value', () => {
    const c = ref.dpv_reduction;
    const I = [...c.I];
    const ovl = I.map(() => 0);
    I[10] = NaN;
    ovl[20] = 1;
    I[20] = 1e9;
    const r = findPeaks('dpv', { E_mV: c.E, I_nA: I, ovl });
    expect(r.dropped).toBe(2);
    expect(r.peaks.length).toBe(1);
    near(r.peaks[0]!.height_nA, -2500, 0.03);
  });
});

describe('bounds set by hand', () => {
  it('the same bounds give the same result', () => {
    for (const [tech, c] of [['cv', ref.cv_reversible], ['dpv', ref.dpv_overlap]] as const) {
      const auto = findPeaks(tech, cols(c));
      expect(findPeaks(tech, cols(c), { manual: auto.peaks })).toEqual(auto);
    }
  });

  it('feet in any order; the peak is marked as set by hand', () => {
    const r = findPeaks('dpv', cols(ref.dpv_reduction), { manual: [{ sweep: 0, dir: -1, base: 'chord', a_mV: -80, b_mV: 320 }] });
    expect(r.peaks[0]).toMatchObject({ manual: true, edge: false });
    near(r.peaks[0]!.height_nA, -2500, 0.02);
  });

  it('a tangent set by hand on a CV', () => {
    const r = findPeaks('cv', cols(ref.cv_reversible), { manual: [{ sweep: 0, dir: 1, base: 'tangent', a_mV: 20, b_mV: 100 }] });
    near(r.peaks[0]!.height_nA, 30000, 0.04);
  });

  it('bounds beside the peak: marked as cut off, or nothing at all', () => {
    const side = findPeaks('dpv', cols(ref.dpv_reduction), { manual: [{ sweep: 0, dir: -1, base: 'tangent', a_mV: 330, b_mV: 100 }] });
    for (const p of side.peaks) expect(p.edge).toBe(true);
    for (const manual of [[{ sweep: 9, dir: 1, base: 'chord', a_mV: 0, b_mV: 100 }], [{ sweep: 0, dir: -1, base: 'chord', a_mV: 100, b_mV: 100 }]] as const)
      expect(findPeaks('dpv', cols(ref.dpv_reduction), { manual: [...manual] }).peaks).toEqual([]);
  });
});

it('the lower hull lies under the points', () => {
  const g = noise(3);
  const x = Array.from({ length: 60 }, (_, i) => 300 - 5 * i);
  const y = x.map(() => g());
  const hull = lowerHull(x, y);
  expect([hull[0], hull[hull.length - 1]]).toEqual([0, 59]);
  for (let k = 1; k < hull.length; k++) {
    const [a, b] = [hull[k - 1]!, hull[k]!];
    for (let i = a; i <= b; i++) expect(y[i]! - (y[a]! + ((y[b]! - y[a]!) * (i - a)) / (b - a))).toBeGreaterThan(-1e-12);
  }
});

describe('calibration line', () => {
  const c = ref.calibration;
  const pts = c.x.map((x, i) => ({ x, y: c.y[i]! }));
  it('the same as scipy linregress; LOD = 3.3 s/b, LOQ = 10 s/b', () => {
    const r = calibrate(pts)!;
    for (const [got, want] of [[r.slope, c.slope], [r.intercept, c.intercept], [r.r2, c.r2], [r.slopeSe, c.slope_se], [r.interceptSe, c.intercept_se], [r.s, c.s], [r.lod, c.lod], [r.loq, c.loq]]) near(got!, want!, 1e-9);
    expect(r).toMatchObject({ n: 6, levels: 6, warnings: [] });
  });
  it('a falling line has a positive limit of detection', () => {
    const r = calibrate(pts.map((p) => ({ x: p.x, y: -p.y })))!;
    expect(r.slope).toBeLessThan(0);
    near(r.lod, c.lod!, 1e-9);
  });
  it('warns about few levels, a limit above the lowest standard and a slope like the scatter', () => {
    expect(calibrate(pts.slice(0, 4))!.warnings).toContain('levels');
    expect(calibrate([1, 2, 3, 4, 5].map((x, i) => ({ x, y: x + [2, -2, 2, -2, 2][i]! })))!.warnings).toEqual(['slope', 'lodAboveLowest']);
  });
  it('no line from two points, one level or equal signals', () => {
    expect(calibrate(pts.slice(0, 2))).toBeNull();
    expect(calibrate([1, 2, 3].map((y) => ({ x: 5, y })))).toBeNull();
    expect(calibrate([1, 2, 3].map((x) => ({ x, y: 7 })))).toBeNull();
    expect(calibrate([...pts, { x: NaN, y: 1 }, { x: 3, y: NaN }])!.n).toBe(6);
  });
});

it('the whole way: DPV of standards to the line', () => {
  const pts = [5, 10, 20, 50, 100].map((x, k) => {
    const g = noise(70 + k);
    const E = triangle([-200, 400], 5);
    const I = E.map((e) => 300 + 0.4 * e + 30 * x * Math.exp(-(((e - 100) / 55) ** 2)) + 3 * g());
    const r = findPeaks('dpv', { E_mV: E, I_nA: I });
    expect(r.peaks.length).toBe(1);
    return { x, y: r.peaks[0]!.height_nA };
  });
  const cal = calibrate(pts)!;
  near(cal.slope, 30, 0.02);
  expect(cal.r2).toBeGreaterThan(0.999);
});

describe('the analysis on a measurement', () => {
  const task = { kind: 'peaks', tech: 'cv', cols: cols(ref.cv_reversible), cycle: 0, manual: null, concentration: { value: 5, unit: 'mM' } } as const;
  const a = runTask(task) as PeakAnalysis;
  it('goes through JSON unchanged', () => {
    expect(a.peaks.length).toBe(2);
    expect(readAnalysis(JSON.parse(JSON.stringify(a)), 'cv')).toEqual(a);
    expect(readAnalysis(a, 'eis')).toBeNull();
    expect(readAnalysis(a, 'lsv')).toBeNull();
    const dpv = analysePeaks({ ...task, tech: 'dpv', cols: cols(ref.dpv_overlap) });
    expect(readAnalysis(JSON.parse(JSON.stringify(dpv)), 'dpv')).toEqual(dpv);
  });
  it('a damaged one is dropped', () => {
    for (const hurt of [
      (d: PeakAnalysis): unknown => ((d.peaks[0] as { E_mV: unknown }).E_mV = '<b>'),
      (d: PeakAnalysis): unknown => (d.pairs[0]!.cathodic = 7),
      (d: PeakAnalysis): unknown => ((d.peaks[0] as { line: unknown }).line = [1, 2]),
      (d: PeakAnalysis): unknown => ((d as { sweeps: unknown }).sweeps = null),
      (d: PeakAnalysis): unknown => (d.version = 9),
    ]) {
      const d = JSON.parse(JSON.stringify(a)) as PeakAnalysis;
      hurt(d);
      expect(readAnalysis(d, 'cv')).toBeNull();
    }
    const d = JSON.parse(JSON.stringify(a)) as PeakAnalysis;
    d.concentration!.value = -1;
    expect((readAnalysis(d, 'cv') as PeakAnalysis).concentration).toBeNull();
  });
});
