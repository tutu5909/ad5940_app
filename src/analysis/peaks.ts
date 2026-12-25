/**
 * Peaks of CV, DPV and SWV curves.
 *
 * Two kinds of baseline:
 *  - "chord": a straight line between the two feet of the peak. For DPV and
 *    SWV, where the current comes back to the background, and for a layer
 *    fixed on the electrode in CV.
 *  - "tangent": a line fitted to the flat part before the peak and drawn on
 *    under it. For CV of a dissolved substance, where the current behind the
 *    peak falls slowly and never returns to the background (Elgrishi et al.,
 *    J. Chem. Educ. 95 (2018) 197; Bard, Faulkner, Electrochemical Methods,
 *    2nd ed., section 6.5).
 *
 * Peaks are looked for in each sweep (one direction of the potential) above
 * the lower convex hull of the curve ("rubber band"), which touches the curve
 * at the feet of the peaks. Sign: anodic current is positive (IUPAC).
 */
import type { Technique } from '../proto/protocol';

export type PeakTech = 'cv' | 'dpv' | 'swv';
export const PEAK_TECHS: readonly Technique[] = ['cv', 'dpv', 'swv'];
export type BaseKind = 'chord' | 'tangent';

/** Bounds set by hand; they replace the automatic ones. */
export interface ManualPeak {
  /** Sweep of the peak (index in the measurement). */
  sweep: number;
  /** +1 anodic, −1 cathodic. */
  dir: 1 | -1;
  base: BaseKind;
  /** chord: the feet; tangent: the part before the peak that the line is fitted to. mV, any order. */
  a_mV: number;
  b_mV: number;
  /** chord, overlapping peaks over one line: the valleys that limit this peak. */
  cut?: [number, number];
}

export interface Peak extends ManualPeak {
  /** Potential of the top. */
  E_mV: number;
  /** Current at the top above the baseline; negative for a cathodic peak. */
  height_nA: number;
  /** Current at the top against zero. */
  I_nA: number;
  /** Area above the baseline, nA·mV, sign as the height. */
  area_nAmV: number;
  /** CV: the same area over time, i.e. the charge; null for pulse techniques, whose current is a difference. */
  charge_nC: number | null;
  /** End of the area: the second foot, or for a tangent where the current meets the line or the sweep ends. */
  end_mV: number;
  /** Baseline from [E, I] to [E, I]. */
  line: [number, number, number, number];
  manual: boolean;
  /** The top is at the end of the scan or of the bounds: the real one may lie beyond. */
  edge: boolean;
}

/** An anodic and a cathodic peak of one couple in CV. */
export interface PeakPair {
  /** Indices in the list of peaks. */
  anodic: number;
  cathodic: number;
  /** Epa − Epc. */
  dE_mV: number;
  /** (Epa + Epc) / 2, close to the formal potential for a reversible couple. */
  E_half_mV: number;
  /** |height of the second peak / height of the first|. */
  ratio: number;
  /**
   * The same ratio without a baseline for the second peak, from currents
   * against zero: i2/i1 = (i2)0/i1 + 0.485 (isp)0/i1 + 0.086, isp = current at
   * the turning point (Nicholson, Anal. Chem. 38 (1966) 1406). Only for
   * dissolved substances (tangent baselines); null otherwise.
   */
  nicholson: number | null;
  /** The anodic peak was scanned first: the ratio is Ipc/Ipa, else Ipa/Ipc. */
  anodicFirst: boolean;
}

export interface PeakResult {
  peaks: Peak[];
  pairs: PeakPair[];
  /** CV: cycle analysed (from 1) and how many there are; 1 of 1 otherwise. */
  cycle: number;
  cycles: number;
  /** Potential range of each sweep of the cycle, in scan order, for setting bounds by hand. */
  sweeps: { index: number; from_mV: number; to_mV: number }[];
  dropped: number;
}

/** Smoothing and search widths. Narrowest real peak: two electrons, 45 mV at half height (90.6/n mV, Bard, Faulkner, section 14.3). */
const SMOOTH_mV = 24;
const TOP_mV = SMOOTH_mV / 2;
/** A peak must stand out by this many σ of the noise ... */
const MIN_SNR = 6;
/** ... and by this part of the current range of the sweep: less for DPV and SWV, where low standards give small peaks. */
const MIN_PART_CV = 0.03;
const MIN_PART_PULSE = 0.01;
/** Narrower bumps are disturbances. */
const MIN_WIDTH_mV = 15;
/** Length of the flat part for the automatic tangent. */
const TANGENT_mV = 80;
/** Distance of the feet from the top, in half widths at half height. */
const FOOT_WIDTHS = 4;
/** Largest distance of two peaks of one couple. */
const PAIR_mV = 400;
const MIN_SWEEP_POINTS = 8;

interface Sweep {
  index: number;
  dir: 1 | -1;
  E: number[];
  I: number[];
  t: number[];
}

/** Split at the turning points of the potential. */
export function sweepsOf(E: number[], I: number[], t: number[]): Sweep[] {
  const steps: number[] = [];
  for (let i = 1; i < E.length; i++) if (E[i] !== E[i - 1]) steps.push(Math.abs(E[i]! - E[i - 1]!));
  steps.sort((a, b) => a - b);
  const tol = (steps[steps.length >> 1] ?? 0) / 2;
  const out: Sweep[] = [];
  let start = 0;
  let ext = 0;
  let dir = 0;
  const push = (end: number): void => {
    out.push({ index: out.length, dir: dir < 0 ? -1 : 1, E: E.slice(start, end), I: I.slice(start, end), t: t.slice(start, end) });
  };
  for (let i = 1; i < E.length; i++) {
    const d = E[i]! - E[ext]!;
    if (dir === 0) {
      if (Math.abs(d) > tol) {
        dir = Math.sign(d);
        ext = i;
      }
    } else if (d * dir >= 0) ext = i;
    else if (-d * dir > tol) {
      // The turning point still has the capacitive current of the old direction.
      push(ext + 1);
      start = ext + 1;
      dir = -dir;
      ext = i;
    }
  }
  if (E.length > 1 && dir !== 0) push(E.length);
  return out;
}

function median(a: number[]): number {
  const b = [...a].sort((x, y) => x - y);
  return b.length ? b[b.length >> 1]! : 0;
}

/** Noise (1 σ) from third differences: Var = 20 σ². */
function noiseOf(y: number[]): number {
  const d: number[] = [];
  for (let i = 3; i < y.length; i++) d.push(Math.abs(y[i]! - 3 * y[i - 1]! + 3 * y[i - 2]! - y[i - 3]!));
  return median(d) / 0.6745 / Math.sqrt(20);
}

/** Parabola y = c0 + c1 u + c2 u² by least squares, u = x − x0 scaled to ±1; null when degenerate. */
function parabola(x: number[], y: number[], i0: number, i1: number, x0: number): { c: [number, number, number]; scale: number } | null {
  let scale = 0;
  for (let i = i0; i <= i1; i++) scale = Math.max(scale, Math.abs(x[i]! - x0));
  if (!scale || i1 - i0 < 2) return null;
  const s = [0, 0, 0, 0, 0];
  const r = [0, 0, 0];
  for (let i = i0; i <= i1; i++) {
    const u = (x[i]! - x0) / scale;
    let p = 1;
    for (let k = 0; k < 5; k++) {
      s[k]! += p;
      if (k < 3) r[k]! += p * y[i]!;
      p *= u;
    }
  }
  const [a, b, c, d, e] = s as [number, number, number, number, number];
  const det = a * (c * e - d * d) - b * (b * e - c * d) + c * (b * d - c * c);
  if (!(Math.abs(det) > 1e-12 * a ** 3)) return null;
  const [p, q, w] = r as [number, number, number];
  return {
    c: [
      (p * (c * e - d * d) - b * (q * e - d * w) + c * (q * d - c * w)) / det,
      (a * (q * e - d * w) - p * (b * e - c * d) + c * (b * w - q * c)) / det,
      (a * (c * w - q * d) - b * (b * w - q * c) + p * (b * d - c * c)) / det,
    ],
    scale,
  };
}

/** Savitzky–Golay smoothing (Anal. Chem. 36 (1964) 1627): the value of a parabola fitted to the points within half_mV. */
function smooth(E: number[], y: number[], half_mV: number): number[] {
  const n = y.length;
  let a = 0;
  let b = 0;
  return y.map((v, i) => {
    while (Math.abs(E[a]! - E[i]!) > half_mV) a++;
    while (b < n - 1 && Math.abs(E[b + 1]! - E[i]!) <= half_mV) b++;
    if (b - a < 4) return v;
    return parabola(E, y, a, b, E[i]!)?.c[0] ?? v;
  });
}

/** Indices of the lower convex hull of y over x (x monotone): Andrew's monotone chain. */
export function lowerHull(x: number[], y: number[]): number[] {
  const s = x.length > 1 && x[x.length - 1]! < x[0]! ? -1 : 1;
  const h: number[] = [];
  for (let i = 0; i < x.length; i++) {
    while (h.length >= 2) {
      const [p, q] = [h[h.length - 2]!, h[h.length - 1]!];
      if (s * (x[q]! - x[p]!) * (y[i]! - y[p]!) - s * (x[i]! - x[p]!) * (y[q]! - y[p]!) > 0) break;
      h.pop();
    }
    h.push(i);
  }
  return h;
}

function lineThrough(E: number[], y: number[], a: number, b: number): (e: number) => number {
  // Least squares over the points a..b.
  const n = b - a + 1;
  let mx = 0;
  let my = 0;
  for (let i = a; i <= b; i++) {
    mx += E[i]! / n;
    my += y[i]! / n;
  }
  let sxx = 0;
  let sxy = 0;
  for (let i = a; i <= b; i++) {
    sxx += (E[i]! - mx) ** 2;
    sxy += (E[i]! - mx) * (y[i]! - my);
  }
  const k = sxx > 0 ? sxy / sxx : 0;
  return (e) => my + k * (e - mx);
}

/** Index of the point nearest to e. */
function near(E: number[], e: number): number {
  let best = 0;
  for (let i = 1; i < E.length; i++) if (Math.abs(E[i]! - e) < Math.abs(E[best]! - e)) best = i;
  return best;
}

/** Mean potential and current of the points around i: a foot without the noise of one point. */
function foot(E: number[], y: number[], i: number): [number, number] {
  let a = i;
  let b = i;
  while (a > 0 && Math.abs(E[a - 1]! - E[i]!) <= TOP_mV) a--;
  while (b < E.length - 1 && Math.abs(E[b + 1]! - E[i]!) <= TOP_mV) b++;
  const n = b - a + 1;
  let e = 0;
  let v = 0;
  for (let k = a; k <= b; k++) {
    e += E[k]! / n;
    v += y[k]! / n;
  }
  return [e, v];
}

/** Everything about one peak with the given bounds; null when nothing stands above the baseline. */
function measure(s: Sweep, m: ManualPeak, manual: boolean, isCv: boolean): Peak | null {
  const { E, t } = s;
  const y = s.I.map((v) => v * m.dir);
  let a = near(E, m.a_mV);
  let b = near(E, m.b_mV);
  if (a > b) [a, b] = [b, a];
  const last = E.length - 1;
  let base: (e: number) => number;
  let i0 = a;
  let i1 = b;
  if (m.base === 'chord') {
    if (b - a < 4) return null;
    const [ea, ya] = foot(E, y, a);
    const [eb, yb] = foot(E, y, b);
    if (ea === eb) return null;
    base = (e) => ya + ((yb - ya) * (e - ea)) / (eb - ea);
    if (m.cut) {
      const [p, q] = [near(E, m.cut[0]), near(E, m.cut[1])];
      const [lo, hi] = [Math.max(a, Math.min(p, q)), Math.min(b, Math.max(p, q))];
      if (hi - lo >= 4) [i0, i1] = [lo, hi];
    }
  } else {
    if (b - a < 2 || last - b < 3) return null;
    base = lineThrough(E, y, a, b);
    i0 = b;
    i1 = last;
  }
  const h = y.map((v, i) => v - base(E[i]!));
  const hs = smooth(E, h, SMOOTH_mV / 2);
  let top = i0;
  if (m.base === 'chord') {
    for (let i = i0; i <= i1; i++) if (hs[i]! > hs[top]!) top = i;
  } else {
    // CV: the first real maximum of the current behind the flat part, not the highest point (which may be the solvent).
    const ys = smooth(E, y, SMOOTH_mV / 2);
    const tops = maxima(ys, i0, i1).filter((i) => hs[i]! > 0);
    const high = Math.max(0, ...tops.map((i) => hs[i]!));
    const pick = tops.find((i) => hs[i]! > 0.3 * high && drop(ys, i, i1) > 0.05 * hs[i]!);
    if (pick !== undefined) top = pick;
    else for (let i = i0; i <= i1; i++) if (hs[i]! > hs[top]!) top = i;
  }
  if (!(hs[top]! > 0)) return null;
  const edge = top <= i0 + 1 || top >= i1 - 1;

  // Top between the points: a parabola through the points around it.
  let E_mV = E[top]!;
  let height = hs[top]!;
  let p = top;
  let q = top;
  while (p > i0 && (Math.abs(E[p - 1]! - E[top]!) <= TOP_mV || top - p < 2)) p--;
  while (q < i1 && (Math.abs(E[q + 1]! - E[top]!) <= TOP_mV || q - top < 2)) q++;
  const src = m.base === 'chord' ? h : y;
  const par = parabola(E, src, p, q, E[top]!);
  if (par && par.c[2] < 0) {
    const u = -par.c[1] / (2 * par.c[2]);
    if (Math.abs(u) <= 1) {
      E_mV = E[top]! + u * par.scale;
      const v = par.c[0] + par.c[1] * u + par.c[2] * u * u;
      height = m.base === 'chord' ? v : v - base(E_mV);
    }
  }

  // Area by the trapezoid rule; for a tangent up to where the current meets the line.
  let end = i1;
  if (m.base === 'tangent') {
    end = last;
    for (let i = top; i <= last; i++) {
      if (hs[i]! <= 0) {
        end = i;
        break;
      }
    }
  }
  let area = 0;
  let charge = 0;
  for (let i = i0 + 1; i <= end; i++) {
    const mean = (h[i]! + h[i - 1]!) / 2;
    area += mean * Math.abs(E[i]! - E[i - 1]!);
    charge += mean * (t[i]! - t[i - 1]!);
  }
  const from = E[a]!;
  const to = m.base === 'chord' ? E[b]! : E[end]!;
  return {
    sweep: s.index,
    dir: m.dir,
    base: m.base,
    a_mV: E[a]!,
    b_mV: E[b]!,
    ...(m.base === 'chord' && (i0 !== a || i1 !== b) ? { cut: [E[i0]!, E[i1]!] as [number, number] } : {}),
    E_mV,
    height_nA: m.dir * height,
    I_nA: m.dir * (height + base(E_mV)),
    area_nAmV: m.dir * area,
    charge_nC: isCv && Number.isFinite(charge) ? m.dir * charge : null,
    end_mV: E[end]!,
    line: [from, m.dir * base(from), to, m.dir * base(to)],
    manual,
    edge,
  };
}

function maxima(y: number[], i0: number, i1: number): number[] {
  const out: number[] = [];
  for (let i = Math.max(1, i0 + 1); i < i1; i++) if (y[i]! > y[i - 1]! && y[i]! >= y[i + 1]!) out.push(i);
  return out;
}

/** How far y falls after i before it rises above y[i] again. */
function drop(y: number[], i: number, i1: number): number {
  let lo = y[i]!;
  for (let k = i + 1; k <= i1 && y[k]! <= y[i]!; k++) lo = Math.min(lo, y[k]!);
  return y[i]! - lo;
}

/** Peaks of one sweep in one direction of the current. */
function detect(s: Sweep, dir: 1 | -1, isCv: boolean): Peak[] {
  const { E } = s;
  const n = E.length;
  if (n < MIN_SWEEP_POINTS) return [];
  const y = s.I.map((v) => v * dir);
  const ys = smooth(E, y, SMOOTH_mV / 2);
  const noise = noiseOf(y);
  const need = Math.max(MIN_SNR * noise, (isCv ? MIN_PART_CV : MIN_PART_PULSE) * (Math.max(...ys) - Math.min(...ys)));
  if (!(need > 0)) return [];
  const hull = lowerHull(E, ys);
  const out: Peak[] = [];
  for (let k = 1; k < hull.length; k++) {
    const a = hull[k - 1]!;
    const b = hull[k]!;
    if (Math.abs(E[b]! - E[a]!) < MIN_WIDTH_mV || b - a < 4) continue;
    const r = Array.from({ length: b - a + 1 }, (_, i) => ys[a + i]! - (ys[a]! + ((ys[b]! - ys[a]!) * (E[a + i]! - E[a]!)) / (E[b]! - E[a]!)));
    // Several peaks over one hull edge: each top that has valleys on both sides.
    const tops = maxima(r, 0, r.length - 1).filter((i) => r[i]! > need);
    const kept: number[] = [];
    for (const i of tops) {
      const prev = kept[kept.length - 1];
      if (prev === undefined) kept.push(i);
      else {
        const valley = Math.min(...r.slice(prev, i + 1));
        const lower = r[prev]! < r[i]! ? prev : i;
        if (r[lower]! - valley > Math.max(need, 0.1 * r[lower]!)) kept.push(i);
        else if (r[i]! > r[prev]!) kept[kept.length - 1] = i;
      }
    }
    // Half height on both sides: the width of each bump.
    const halves = kept.map((i) => {
      let l = i;
      let g = i;
      while (l > 0 && r[l]! > r[i]! / 2) l--;
      while (g < r.length - 1 && r[g]! > r[i]! / 2) g++;
      return [a + l, a + g] as const;
    });
    // The hull touches the lowest points, so with noise it lies too low, and on a flat background far from
    // the peak. The feet go where the peak has faded: 4 half widths from the top (reversible DPV peak: under 1 % left).
    const away = (i: number, half: number, step: 1 | -1, end: number): number => {
      const e = Math.abs(E[a + i]! - E[half]!) * FOOT_WIDTHS;
      let k = a + i;
      while (k !== end && Math.abs(E[k]! - E[a + i]!) < e) k += step;
      return k;
    };
    const fa = kept.length ? away(kept[0]!, halves[0]![0], -1, a) : a;
    const fb = kept.length ? away(kept[kept.length - 1]!, halves[kept.length - 1]![1], 1, b) : b;
    kept.forEach((i, j) => {
      const top = a + i;
      const [l, g] = halves[j]!;
      if (Math.abs(E[g]! - E[l]!) < MIN_WIDTH_mV) return;
      let peak: Peak | null = null;
      if (isCv) {
        // In CV a peak of a dissolved substance needs a real maximum: the current must fall behind it.
        if (drop(ys, highest(E, ys, top), n - 1) < Math.max(need / 2, 0.05 * r[i]!)) return;
        const back = Math.abs(ys[b]! - ys[a]!);
        // Symmetric and back at the background: a layer on the electrode.
        const left = Math.abs(E[top]! - E[l]!);
        const right = Math.abs(E[g]! - E[top]!);
        const layer = back < 0.15 * r[i]! && Math.max(left, right) < 1.35 * Math.min(left, right);
        if (layer) peak = measure(s, { sweep: s.index, dir, base: 'chord', a_mV: E[fa]!, b_mV: E[fb]! }, false, true);
        else {
          const f = flatPart(E, ys, noise, j === 0 ? 0 : a + kept[j - 1]!, top);
          if (f) peak = measure(s, { sweep: s.index, dir, base: 'tangent', a_mV: E[f[0]]!, b_mV: E[f[1]]! }, false, true);
        }
      } else {
        // Overlapping peaks share the line between the outer feet, but each has its own part of the area.
        const m: ManualPeak = { sweep: s.index, dir, base: 'chord', a_mV: E[fa]!, b_mV: E[fb]! };
        if (kept.length > 1) {
          const from = j === 0 ? fa - a : lowest(r, kept[j - 1]!, i);
          const to = j === kept.length - 1 ? fb - a : lowest(r, i, kept[j + 1]!);
          m.cut = [E[a + from]!, E[a + to]!];
        }
        peak = measure(s, m, false, false);
      }
      if (peak && Math.abs(peak.height_nA) > need) out.push(peak);
    });
  }
  return out;
}

/** The highest point around i: noise makes several tops on a flat one. */
function highest(E: number[], y: number[], i: number): number {
  let best = i;
  for (let k = i; k >= 0 && Math.abs(E[k]! - E[i]!) <= 2 * SMOOTH_mV; k--) if (y[k]! > y[best]!) best = k;
  for (let k = i; k < y.length && Math.abs(E[k]! - E[i]!) <= 2 * SMOOTH_mV; k++) if (y[k]! > y[best]!) best = k;
  return best;
}

function lowest(r: number[], a: number, b: number): number {
  let best = a;
  for (let i = a; i <= b; i++) if (r[i]! < r[best]!) best = i;
  return best;
}

/**
 * The part before the peak where the current changes most evenly: of all
 * windows up to TANGENT_mV long that end before the rise, the one with the
 * lowest slope; the rise of the peak itself is always steeper.
 */
function flatPart(E: number[], y: number[], noise: number, from: number, top: number): [number, number] | null {
  const span = Math.abs(E[top]! - E[from]!);
  const len = Math.min(TANGENT_mV, span / 3);
  let best: [number, number] | null = null;
  let bestSlope = Infinity;
  // Leave out the first moments of the sweep: the double layer is still charging.
  const skip = Math.min(2, Math.floor((top - from) / 10));
  for (let a = from + skip; a < top; a++) {
    let b = a;
    while (b < top && Math.abs(E[b]! - E[a]!) < len) b++;
    if (b >= top || b - a < 2) break;
    const k = Math.abs(y[b]! - y[a]!) / Math.abs(E[b]! - E[a]!);
    // Equal within the noise: the later one, closer to the peak.
    if (k <= bestSlope + noise / len) {
      best = [a, b];
      bestSlope = Math.min(bestSlope, k);
    }
  }
  return best;
}

/**
 * Is a bump above the hull a peak? A peak bends most at its top and bends the
 * other way at both feet, about three times less. The start of a steep rise
 * (the solvent), a bent background and the slopes beside a peak of the other
 * sign do not. A straight background does not change the bends.
 */
function hasFeet(s: Sweep, p: Peak): boolean {
  const { E, I } = s;
  const [lo, hi] = p.cut ?? [p.a_mV, p.b_mV];
  const [a, b] = [near(E, lo), near(E, hi)].sort((x, y) => x - y) as [number, number];
  // Second derivative from parabolas a third of the peak width to each side.
  const half = Math.max(SMOOTH_mV, Math.abs(p.area_nAmV / p.height_nA) / 3);
  const top = near(E, p.E_mV);
  const bend = (i: number): number => {
    let l = i;
    let r = i;
    while (l > 0 && Math.abs(E[l - 1]! - E[i]!) <= half) l--;
    while (r < E.length - 1 && Math.abs(E[r + 1]! - E[i]!) <= half) r++;
    const c = i - l >= 2 && r - i >= 2 ? parabola(E, I, l, r, E[i]!) : null;
    return c ? (-2 * p.dir * c.c[2]) / c.scale ** 2 : NaN;
  };
  const at = bend(top);
  if (!(at > 0)) return false;
  let most = 0;
  let left = 0;
  let right = 0;
  for (let i = a; i <= b; i++) {
    const c = bend(i);
    if (Number.isNaN(c)) continue;
    most = Math.max(most, Math.abs(c));
    if (i < top) left = Math.max(left, -c);
    else right = Math.max(right, -c);
  }
  return at > 0.5 * most && Math.min(left, right) > 0.1 * at;
}

function pairsOf(peaks: Peak[], sweeps: Sweep[]): PeakPair[] {
  const cand: { a: number; c: number; d: number }[] = [];
  peaks.forEach((p, a) => {
    if (p.dir !== 1) return;
    peaks.forEach((q, c) => {
      if (q.dir === -1 && q.sweep !== p.sweep && Math.abs(p.E_mV - q.E_mV) <= PAIR_mV) cand.push({ a, c, d: Math.abs(p.E_mV - q.E_mV) });
    });
  });
  cand.sort((x, y) => x.d - y.d);
  const used = new Set<number>();
  const out: PeakPair[] = [];
  for (const { a, c } of cand) {
    if (used.has(a) || used.has(c)) continue;
    used.add(a).add(c);
    const p = peaks[a]!;
    const q = peaks[c]!;
    const anodicFirst = p.sweep < q.sweep;
    const [first, second] = anodicFirst ? [p, q] : [q, p];
    let nicholson: number | null = null;
    if (first.base === 'tangent' && second.base === 'tangent' && second.sweep === first.sweep + 1) {
      const s = sweeps.find((v) => v.index === first.sweep)!;
      const isp = s.I[s.I.length - 1]!;
      const i1 = Math.abs(first.height_nA);
      const v = (second.dir * second.I_nA) / i1 + (0.485 * first.dir * isp) / i1 + 0.086;
      if (Number.isFinite(v) && v > 0) nicholson = v;
    }
    out.push({
      anodic: a,
      cathodic: c,
      dE_mV: p.E_mV - q.E_mV,
      E_half_mV: (p.E_mV + q.E_mV) / 2,
      ratio: Math.abs(second.height_nA / first.height_nA),
      nicholson,
      anodicFirst,
    });
  }
  return out.sort((x, y) => x.anodic - y.anodic);
}

export interface PeakOptions {
  /** CV cycle from 1; 0 or missing = the last one. */
  cycle?: number;
  /** Peaks given by hand: then nothing is looked for. */
  manual?: (ManualPeak & { manual?: boolean })[] | null;
}

/** Find the peaks, or measure those given by hand. */
export function findPeaks(tech: PeakTech, cols: Record<string, number[]>, o: PeakOptions = {}): PeakResult {
  const E: number[] = [];
  const I: number[] = [];
  const t: number[] = [];
  let dropped = 0;
  const n = cols.E_mV?.length ?? 0;
  for (let i = 0; i < n; i++) {
    const ok = Number.isFinite(cols.E_mV![i]) && Number.isFinite(cols.I_nA?.[i]) && cols.ovl?.[i] !== 1;
    if (!ok) {
      dropped++;
      continue;
    }
    E.push(cols.E_mV![i]!);
    I.push(cols.I_nA![i]!);
    t.push(cols.t_s?.[i] ?? NaN);
  }
  const all = sweepsOf(E, I, t);
  // A cycle is two sweeps; what is left after the last one (back to the start potential) belongs to it.
  const isCv = tech === 'cv';
  const cycles = isCv ? Math.max(1, Math.floor(all.length / 2)) : 1;
  const cycle = o.cycle && o.cycle >= 1 && o.cycle <= cycles ? Math.floor(o.cycle) : cycles;
  const use = isCv ? all.slice(2 * (cycle - 1), cycle === cycles ? undefined : 2 * cycle) : all;
  const peaks: Peak[] = [];
  if (o.manual) {
    for (const m of o.manual) {
      const s = use.find((v) => v.index === m.sweep);
      const p = s && measure(s, m, m.manual ?? true, isCv);
      if (p) peaks.push(p);
    }
  } else {
    for (const s of use) {
      let found: Peak[];
      if (isCv) found = detect(s, s.dir, true);
      else {
        // Oxidation gives positive and reduction negative peaks: take the direction that stands out more.
        const [up, down] = ([1, -1] as const).map((d) => detect(s, d, false).filter((p) => hasFeet(s, p))) as [Peak[], Peak[]];
        const top = (v: Peak[]): number => Math.max(0, ...v.map((p) => Math.abs(p.height_nA)));
        found = top(up) >= top(down) ? up : down;
      }
      // The rest of a cycle can show the same peak again.
      for (const p of found) if (!peaks.some((q) => q.dir === p.dir && Math.abs(q.E_mV - p.E_mV) < 30)) peaks.push(p);
    }
  }
  return {
    peaks,
    pairs: isCv ? pairsOf(peaks, use) : [],
    cycle,
    cycles,
    sweeps: use.map((s) => ({ index: s.index, from_mV: s.E[0]!, to_mV: s.E[s.E.length - 1]! })),
    dropped,
  };
}
