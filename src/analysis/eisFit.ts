/**
 * Fit of an equivalent circuit to a spectrum: complex nonlinear least squares
 * (Boukamp, Solid State Ionics 20 (1986) 31) with modulus weighting,
 *
 *   S(p) = Σ [(Z'ᵢ − Z'(ωᵢ,p))² + (Z"ᵢ − Z"(ωᵢ,p))²] / |Zᵢ|²
 *
 * minimised with the Levenberg–Marquardt method (Marquardt, J. Soc. Ind.
 * Appl. Math. 11 (1963) 431). Values that span decades (R, C, Q, σ, τ, L) are
 * fitted as logarithms, so they stay positive and well scaled; α is fitted as
 * it is, between ALPHA_MIN and 1. Several starts guard against local minima.
 */
import { apexHz, cpeCapacitance, impedance, parseCircuit, readyCircuit, UNITS, type Circuit, type CircuitId, type ParamDef } from './circuit';
import { eigSym, solveSpd, uniform } from './linalg';
import { MIN_POINTS, type Spectrum } from './spectrum';

const ALPHA_MIN = 0.3;
const MAX_ITER = 100;
const STARTS_READY = 12;
const STARTS_CUSTOM = 40;
/** A value whose standard error is above this fraction is reported as not determined. */
export const REL_SE_MAX = 0.3;
/** The same for α, which is not a scale. */
export const ALPHA_SE_MAX = 0.1;
/** No instrument repeats better than this; keeps noise-free data from looking exact in the checks. */
const NOISE_FLOOR = 1e-3;
/** Pairs of parameters above this correlation are reported (advanced interface). */
export const CORR_MAX = 0.98;

/** Why a value cannot be trusted; null = it can. */
export type ParamProblem = 'noEffect' | 'uncertain' | 'limit' | 'ambiguous' | 'extrapolated';

export interface FitParam {
  /** Name in the circuit text (R1, CPE1.Q). */
  name: string;
  /** Symbol shown (Rct); the name for a custom circuit. */
  symbol: string;
  kind: ParamDef['kind'];
  unit: string;
  value: number;
  /** Standard error (1 σ) in the unit of the value; null when it cannot be computed. */
  se: number | null;
  problem: ParamProblem | null;
  /** Extrapolated: the frequency of the top of the semicircle. */
  apex_Hz?: number;
}

export interface FitDerived {
  /** Capacitance of a CPE (Hsu, Mansfeld 2001). */
  symbol: string;
  unit: string;
  value: number;
}

export interface FitResult {
  circuit: CircuitId;
  code: string;
  params: FitParam[];
  derived: FitDerived[];
  /** √(S / (2N − p)): typical deviation as a fraction of |Z|. */
  rms: number;
  /** S, the weighted sum of squares. */
  chi2: number;
  points: number;
  f_min_Hz: number;
  f_max_Hz: number;
  /** Starts that ended in the reported minimum, of all starts. */
  startsAgree: number;
  starts: number;
  /** Strongly correlated pairs of symbols. */
  correlated: { a: string; b: string; r: number }[];
}

export class FitError extends Error {
  constructor(
    readonly key: 'fewPoints' | 'noStart',
    readonly vars: Record<string, number> = {},
  ) {
    super(key);
  }
}

interface Box {
  lo: Float64Array;
  hi: Float64Array;
}

interface Scales {
  zMin: number;
  zMax: number;
  wMin: number;
  wMax: number;
}

function scalesOf(s: Spectrum): Scales {
  let zMin = Infinity;
  let zMax = 0;
  for (let i = 0; i < s.f.length; i++) {
    const m = Math.hypot(s.re[i]!, s.im[i]!);
    zMin = Math.min(zMin, m);
    zMax = Math.max(zMax, m);
  }
  return { zMin, zMax, wMin: 2 * Math.PI * s.f[s.f.length - 1]!, wMax: 2 * Math.PI * s.f[0]! };
}

/** Search limits: four decades beyond anything the data could show. */
function limits(kind: ParamDef['kind'], s: Scales): [number, number] {
  const lo = 1e-4;
  const hi = 1e4;
  switch (kind) {
    case 'R':
      return [s.zMin * lo, s.zMax * hi];
    case 'C':
      return [lo / (s.wMax * s.zMax), hi / (s.wMin * s.zMin)];
    case 'Q': // between a capacitor and, at α = ALPHA_MIN, a much larger number
      return [lo / (s.wMax * s.zMax), (hi / s.zMin) * Math.max(1, 1 / s.wMin)];
    case 'L':
      return [(lo * s.zMin) / s.wMax, (hi * s.zMax) / s.wMin];
    case 'sigma':
      return [lo * s.zMin * Math.sqrt(s.wMin), hi * s.zMax * Math.sqrt(s.wMax)];
    case 'tau':
      return [lo / s.wMax, hi / s.wMin];
    case 'alpha':
      return [ALPHA_MIN, 1];
  }
}

const isLog = (p: ParamDef): boolean => p.kind !== 'alpha';

/** Frequencies (ω) of the local maxima of −Z", highest first. */
function peaks(s: Spectrum): number[] {
  const y = s.im.map((v) => -v);
  const top = Math.max(...y);
  const out: number[] = [];
  for (let i = 1; i < y.length - 1; i++) {
    if (y[i]! > y[i - 1]! && y[i]! >= y[i + 1]! && y[i]! > 0.05 * top) out.push(2 * Math.PI * s.f[i]!);
  }
  return out.slice(0, 4);
}

/** Start values read off the plot: the left end is the first R, the width goes to the other R, the tops of the arcs give C. */
function firstGuess(c: Circuit, s: Spectrum, sc: Scales): Float64Array {
  const n = s.f.length;
  const rHigh = Math.max(s.re[0]!, sc.zMin * 0.05);
  const width = Math.max(Math.max(...s.re) - rHigh, sc.zMax * 0.1);
  const kinds = c.params.map((p) => p.kind);
  const nR = Math.max(1, kinds.filter((k) => k === 'R').length - 1);
  const nCap = Math.max(1, kinds.filter((k) => k === 'C' || k === 'Q').length);
  let ws = peaks(s);
  if (ws.length < nCap) {
    const span = Math.log(sc.wMax / sc.wMin);
    ws = Array.from({ length: nCap }, (_, i) => sc.wMax * Math.exp((-span * (i + 1)) / (nCap + 1)));
  }
  let iR = 0;
  let iCap = 0;
  const guess = new Float64Array(kinds.length);
  kinds.forEach((k, i) => {
    switch (k) {
      case 'R':
        guess[i] = iR++ === 0 ? rHigh : width / nR;
        break;
      case 'C':
        guess[i] = 1 / (ws[iCap++]! * (width / nR));
        break;
      case 'Q':
        guess[i] = 1 / (ws[iCap++]! ** 0.9 * (width / nR));
        break;
      case 'alpha':
        guess[i] = 0.9;
        break;
      case 'sigma': // −Z" of the lowest frequency as if all of it were diffusion
        guess[i] = Math.max(Math.abs(s.im[n - 1]!), 0.01 * width) * Math.sqrt(sc.wMin);
        break;
      case 'tau':
        guess[i] = 1 / Math.sqrt(sc.wMin * sc.wMax);
        break;
      case 'L':
        guess[i] = (0.1 * sc.zMin) / sc.wMax;
        break;
    }
  });
  return guess;
}

class Problem {
  readonly n: number;
  readonly np: number;
  private readonly wt: Float64Array;
  readonly box: Box;
  private readonly p: Float64Array;

  constructor(
    readonly c: Circuit,
    readonly s: Spectrum,
    readonly sc: Scales,
  ) {
    this.n = s.f.length;
    this.np = c.params.length;
    this.wt = Float64Array.from(s.f, (_, i) => 1 / Math.hypot(s.re[i]!, s.im[i]!));
    const lim = c.params.map((p) => limits(p.kind, sc));
    this.box = { lo: Float64Array.from(lim, (l, i) => this.toX(i, l[0])), hi: Float64Array.from(lim, (l, i) => this.toX(i, l[1])) };
    this.p = new Float64Array(this.np);
  }

  toX(i: number, v: number): number {
    return isLog(this.c.params[i]!) ? Math.log(v) : v;
  }

  toP(x: ArrayLike<number>, out: Float64Array = new Float64Array(this.np)): Float64Array {
    for (let i = 0; i < this.np; i++) out[i] = isLog(this.c.params[i]!) ? Math.exp(x[i]!) : x[i]!;
    return out;
  }

  /** Weighted residuals (data − model) / |Z|: N real parts, then N imaginary parts. */
  residuals(x: ArrayLike<number>, out: Float64Array): number {
    const p = this.toP(x, this.p);
    let S = 0;
    for (let i = 0; i < this.n; i++) {
      const z = impedance(this.c, this.s.f[i]!, p);
      const a = (this.s.re[i]! - z[0]) * this.wt[i]!;
      const b = (this.s.im[i]! - z[1]) * this.wt[i]!;
      out[i] = a;
      out[this.n + i] = b;
      S += a * a + b * b;
    }
    return S;
  }

  /** Derivatives of the residuals by central differences. */
  jacobian(x: Float64Array, J: Float64Array[]): void {
    const h = 1e-5;
    const a = new Float64Array(2 * this.n);
    const b = new Float64Array(2 * this.n);
    const y = Float64Array.from(x);
    for (let k = 0; k < this.np; k++) {
      y[k] = x[k]! + h;
      this.residuals(y, a);
      y[k] = x[k]! - h;
      this.residuals(y, b);
      y[k] = x[k]!;
      const col = J[k]!;
      for (let i = 0; i < col.length; i++) col[i] = (a[i]! - b[i]!) / (2 * h);
    }
  }
}

function normal(J: Float64Array[], r: Float64Array): { A: Float64Array; g: Float64Array } {
  const n = J.length;
  const A = new Float64Array(n * n);
  const g = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      let s = 0;
      for (let k = 0; k < r.length; k++) s += J[i]![k]! * J[j]![k]!;
      A[i * n + j] = s;
      A[j * n + i] = s;
    }
    let s = 0;
    for (let k = 0; k < r.length; k++) s += J[i]![k]! * r[k]!;
    g[i] = s;
  }
  return { A, g };
}

interface Minimum {
  x: Float64Array;
  S: number;
}

/** Levenberg–Marquardt from x0 inside the box; a parameter pushed out of its limit stays there for the step. */
function minimise(pr: Problem, x0: Float64Array): Minimum {
  const { np } = pr;
  const m = 2 * pr.n;
  let x: Float64Array = Float64Array.from(x0, (v, i) => Math.min(pr.box.hi[i]!, Math.max(pr.box.lo[i]!, v)));
  let r: Float64Array = new Float64Array(m);
  let S = pr.residuals(x, r);
  const J = Array.from({ length: np }, () => new Float64Array(m));
  let lambda = 1e-2;
  for (let it = 0; it < MAX_ITER; it++) {
    pr.jacobian(x, J);
    const { A, g } = normal(J, r);
    const free: number[] = [];
    for (let i = 0; i < np; i++) {
      const atLo = x[i]! <= pr.box.lo[i]! && g[i]! > 0;
      const atHi = x[i]! >= pr.box.hi[i]! && g[i]! < 0;
      if (!atLo && !atHi) free.push(i);
    }
    const nf = free.length;
    if (nf === 0) break;
    let dMax = 0;
    for (const i of free) dMax = Math.max(dMax, A[i * np + i]!);
    let done = false;
    let ok = false;
    while (!ok && lambda < 1e12) {
      const M = new Float64Array(nf * nf);
      const b = new Float64Array(nf);
      free.forEach((i, a) => {
        free.forEach((j, c) => (M[a * nf + c] = A[i * np + j]!));
        M[a * nf + a]! += lambda * Math.max(A[i * np + i]!, 1e-12 * dMax, 1e-300);
        b[a] = -g[i]!;
      });
      const d = solveSpd(M, nf, b);
      if (d) {
        const y = Float64Array.from(x);
        let step = 0;
        free.forEach((i, a) => {
          // At most a factor of e² per step: the model is far from linear beyond.
          const s = Math.max(-2, Math.min(2, d[a]!));
          y[i] = Math.min(pr.box.hi[i]!, Math.max(pr.box.lo[i]!, x[i]! + s));
          step = Math.max(step, Math.abs(y[i]! - x[i]!));
        });
        const ry = new Float64Array(m);
        const Sy = pr.residuals(y, ry);
        if (Number.isFinite(Sy) && Sy <= S) {
          done = S - Sy <= 1e-12 * S + 1e-28 && step < 1e-6;
          x = y;
          r = ry;
          S = Sy;
          ok = true;
          lambda = Math.max(lambda / 10, 1e-14);
          break;
        }
        if (step < 1e-12) break;
      }
      lambda *= 10;
    }
    if (!ok || done) break;
  }
  return { x, S };
}

/** Values of each kind in order: two solutions that only swap equal elements look the same. */
function sorted(c: Circuit, x: Float64Array): Float64Array {
  const out = Float64Array.from(x);
  for (const kind of new Set(c.params.map((p) => p.kind))) {
    const idx = c.params.map((_, i) => i).filter((i) => c.params[i]!.kind === kind);
    const v = idx.map((i) => x[i]!).sort((a, b) => a - b);
    idx.forEach((i, k) => (out[i] = v[k]!));
  }
  return out;
}

/** Fit a ready circuit, or the custom one given as text. Throws FitError and CircuitError. */
export function fitCircuit(s: Spectrum, id: CircuitId, customCode = ''): FitResult {
  const ready = readyCircuit(id);
  const c = parseCircuit(ready ? ready.code : customCode);
  const np = c.params.length;
  const n = s.f.length;
  if (n < MIN_POINTS || 2 * n < np + 4) throw new FitError('fewPoints', { n, min: Math.max(MIN_POINTS, Math.ceil(np / 2) + 2) });
  const sc = scalesOf(s);
  const pr = new Problem(c, s, sc);

  // Starts: the guess, then the same scattered by up to ±1.5 decades.
  const guess = Float64Array.from(firstGuess(c, s, sc), (v, i) => pr.toX(i, v));
  const rnd = uniform(0x5eed);
  const starts = ready ? STARTS_READY : STARTS_CUSTOM;
  const found: Minimum[] = [];
  for (let k = 0; k < starts; k++) {
    const spread = k === 0 ? 0 : Math.LN10 * (0.5 + k / (starts - 1));
    const x0 = Float64Array.from(guess, (v, i) => (c.params[i]!.kind === 'alpha' ? (k === 0 ? v : 0.5 + 0.5 * rnd()) : v + spread * (2 * rnd() - 1)));
    const m = minimise(pr, x0);
    if (Number.isFinite(m.S)) found.push(m);
  }
  if (found.length === 0) throw new FitError('noStart');
  found.sort((a, b) => a.S - b.S);
  const best = found[0]!;
  let x = best.x;
  // Two time constants: the faster one first.
  if (id === 'twoRc' && x[1]! + x[2]! > x[3]! + x[4]!) x = Float64Array.of(x[0]!, x[3]!, x[4]!, x[1]!, x[2]!);

  // Covariance s² (JᵀJ)⁻¹ through the eigenvalues of the scaled matrix, so a direction the data do not see shows up as an infinite error.
  const dof = 2 * n - np;
  const r = new Float64Array(2 * n);
  const S = pr.residuals(x, r);
  const J = Array.from({ length: np }, () => new Float64Array(2 * n));
  pr.jacobian(x, J);
  const { A } = normal(J, r);
  const d = Float64Array.from({ length: np }, (_, i) => Math.sqrt(A[i * np + i]!));
  // Column so small that the data do not see it: a factor of e changes nothing measurable.
  const seen = Array.from(d, (v) => v > 1e-9);
  const N = new Float64Array(np * np);
  for (let i = 0; i < np; i++) for (let j = 0; j < np; j++) N[i * np + j] = i === j ? 1 : seen[i] && seen[j] ? A[i * np + j]! / (d[i]! * d[j]!) : 0;
  const { values, V } = eigSym(N, np);
  const inv = (i: number, j: number): number => {
    let sum = 0;
    for (let k = 0; k < np; k++) {
      const vv = V[i * np + k]! * V[j * np + k]!;
      if (Math.abs(vv) > 1e-14) sum += vv / Math.max(values[k]!, 1e-13);
    }
    return sum;
  };
  const rms = Math.sqrt(S / dof);
  const seX = (i: number, sigma: number): number => (seen[i] ? (sigma * Math.sqrt(inv(i, i))) / d[i]! : Infinity);

  // Other starts that fit as well (within 2 σ, ΔS ≤ 4 s²) but with other values.
  const sFloor = Math.max(rms, NOISE_FLOOR);
  const ref = sorted(c, best.x);
  const spreadOf = new Float64Array(np);
  let agree = 0;
  for (const m of found) {
    if (m.S - best.S > 4 * sFloor * sFloor) continue;
    agree++;
    sorted(c, m.x).forEach((v, i) => (spreadOf[i] = Math.max(spreadOf[i]!, Math.abs(v - ref[i]!))));
  }
  const kindSpread = (i: number): number => {
    // For ready circuits the order is fixed; for a custom one compare by kind.
    if (ready && id !== 'twoRc') return spreadOf[i]!;
    let max = 0;
    c.params.forEach((q, k) => {
      if (q.kind === c.params[i]!.kind && Math.abs(ref[k]! - x[i]!) < 1e-9) max = Math.max(max, spreadOf[k]!);
    });
    return max;
  };

  const p = pr.toP(x);
  const f_min_Hz = s.f[n - 1]!;
  const f_max_Hz = s.f[0]!;
  const params: FitParam[] = c.params.map((q, i) => {
    const alpha = q.kind === 'alpha';
    const se = seX(i, rms);
    const seChecked = seX(i, sFloor);
    const max = alpha ? ALPHA_SE_MAX : REL_SE_MAX;
    const atLimit = x[i]! <= pr.box.lo[i]! + 1e-9 || (!alpha && x[i]! >= pr.box.hi[i]! - 1e-9);
    let problem: ParamProblem | null = null;
    if (atLimit) problem = 'limit';
    else if (!(seChecked < 3)) problem = 'noEffect';
    else if (seChecked > max) problem = 'uncertain';
    else if (kindSpread(i) > max) problem = 'ambiguous';
    const abs = alpha ? se : se * p[i]!;
    return { name: q.name, symbol: ready?.symbols[i] ?? q.name, kind: q.kind, unit: UNITS[q.kind], value: p[i]!, se: Number.isFinite(abs) ? abs : null, problem };
  });

  // Semicircles whose top was not measured, and the capacitance of a CPE.
  const derived: FitDerived[] = [];
  for (const [iR, iC, iA] of ready?.arcs ?? []) {
    const R = params[iR]!;
    const cap = params[iC]!;
    const alpha = iA < 0 ? 1 : p[iA]!;
    const apex = apexHz(R.value, cap.value, alpha);
    if (!R.problem && !cap.problem && (apex < f_min_Hz || apex > f_max_Hz)) {
      R.problem = 'extrapolated';
      R.apex_Hz = apex;
    }
    if (iA >= 0 && !(R.problem || cap.problem || params[iA]!.problem)) derived.push({ symbol: 'Cdl', unit: 'F', value: cpeCapacitance(R.value, cap.value, alpha) });
  }

  const correlated: FitResult['correlated'] = [];
  for (let i = 0; i < np; i++) {
    for (let j = i + 1; j < np; j++) {
      if (!seen[i] || !seen[j]) continue;
      const rho = inv(i, j) / Math.sqrt(inv(i, i) * inv(j, j));
      if (Math.abs(rho) > CORR_MAX) correlated.push({ a: params[i]!.symbol, b: params[j]!.symbol, r: Math.max(-1, Math.min(1, rho)) });
    }
  }
  return { circuit: id, code: c.code, params, derived, rms, chi2: S, points: n, f_min_Hz, f_max_Hz, startsAgree: agree, starts, correlated };
}

/** The fitted curve at the given frequencies. */
export function fitCurve(fit: Pick<FitResult, 'code' | 'params'>, f: number[]): { re: number[]; im: number[] } {
  const c = parseCircuit(fit.code);
  const p = fit.params.map((q) => q.value);
  const re: number[] = [];
  const im: number[] = [];
  for (const v of f) {
    const z = impedance(c, v, p);
    re.push(z[0]);
    im.push(z[1]);
  }
  return { re, im };
}

/** Frequencies for a smooth curve: logarithmic from the lowest to the highest measured one. */
export function curveFreqs(f_min_Hz: number, f_max_Hz: number, n = 200): number[] {
  const k = Math.log(f_max_Hz / f_min_Hz);
  return Array.from({ length: n }, (_, i) => f_min_Hz * Math.exp((k * i) / (n - 1)));
}
