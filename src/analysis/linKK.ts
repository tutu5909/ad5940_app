/**
 * Data check: linear Kramers–Kronig test (Lin-KK), Schönleber, Klotz,
 * Ivers-Tiffée, Electrochim. Acta 131 (2014) 20, doi:10.1016/j.electacta.2014.01.034.
 *
 * A chain of a resistor, an inductor and M RC elements with fixed time
 * constants always obeys the Kramers–Kronig relations. If it cannot follow the
 * data, the data do not come from a linear cell that stayed the same during
 * the measurement. M grows until μ = 1 − Σ|R_k<0| / Σ|R_k≥0| falls to 0.85 or
 * below, the value of the paper: from there more elements would fit the noise.
 *
 * Own addition (DECISIONS A-040): with a single ideal RC, like the dummy cell,
 * μ stops the search far too early (residuals above 20 % for perfect data), so
 * when the residuals are still too large M goes on up to 4 elements per
 * decade, also with a series capacitor (for cells without a low-frequency
 * limit). Such a model still obeys Kramers–Kronig, so a good fit proves the
 * same. If no M is enough, points are left out from the low end, from the high
 * end or one by one; the shortest way to consistent data says where the
 * problem is.
 *
 * impedance.py has the same method; the tests compare both (tests/fixtures/eis).
 */
import { lstsq } from './linalg';
import { MIN_POINTS, type Spectrum } from './spectrum';

/** Limit of μ (Schönleber et al. 2014, section 3). */
export const MU_LIMIT = 0.85;
const M_MAX = 50;
/** Residuals below 1 % of |Z| are fine whatever the noise is. */
const LIMIT_MIN = 0.01;
/** Allowed residual in units of the noise: |Δ| of Gaussian noise passes it once in exp(−4.5²/2) = 1 of 25 000 points. */
const NOISE_FACTOR = 4.5;
/** Above this noise the check says so: it could miss a real problem. */
const NOISY = 0.015;
/** Fewest points and decades for the check. */
export const KK_MIN_POINTS = 10;
const KK_MIN_DECADES = 1;

export interface KkFit {
  M: number;
  mu: number;
  /** Residuals (data − model) / |Z|, in the order of the spectrum. */
  dRe: number[];
  dIm: number[];
}

/** One Lin-KK fit with a given M: real and imaginary parts together, weight 1/|Z|. */
export function kkFit(s: Spectrum, M: number, cap: boolean): KkFit {
  const N = s.f.length;
  const w = s.f.map((f) => 2 * Math.PI * f);
  const wMax = Math.max(...w);
  const wMin = Math.min(...w);
  // τ from 1/ω_max to 1/ω_min, evenly on a log scale (eq. 11 and 12 of the paper).
  const tau = Array.from({ length: M }, (_, k) => (M === 1 ? 1 / wMin : (1 / wMax) * (wMax / wMin) ** (k / (M - 1))));
  const cols = M + 2 + (cap ? 1 : 0);
  const A = new Float64Array(2 * N * cols);
  const b = new Float64Array(2 * N);
  const zs = Math.max(...s.f.map((_, i) => Math.hypot(s.re[i]!, s.im[i]!)));
  for (let i = 0; i < N; i++) {
    const wt = 1 / Math.hypot(s.re[i]!, s.im[i]!);
    const re = i * cols;
    const im = (N + i) * cols;
    A[re] = zs * wt;
    for (let k = 0; k < M; k++) {
      const x = w[i]! * tau[k]!;
      const den = 1 + x * x;
      A[re + 1 + k] = (zs * wt) / den;
      A[im + 1 + k] = (-zs * wt * x) / den;
    }
    A[im + M + 1] = (zs * wt * w[i]!) / wMax;
    if (cap) A[im + M + 2] = (-zs * wt * wMin) / w[i]!;
    b[i] = s.re[i]! * wt;
    b[N + i] = s.im[i]! * wt;
  }
  const x = lstsq(Float64Array.from(A), 2 * N, cols, Float64Array.from(b));
  const d = Array.from({ length: 2 * N }, (_, i) => {
    let v = b[i]!;
    for (let k = 0; k < cols; k++) v -= A[i * cols + k]! * x[k]!;
    return v;
  });
  let pos = 0;
  let neg = 0;
  for (let k = 1; k <= M; k++) {
    if (x[k]! >= 0) pos += x[k]!;
    else neg -= x[k]!;
  }
  return { M, mu: pos > 0 ? 1 - neg / pos : 0, dRe: d.slice(0, N), dIm: d.slice(N) };
}

/** Lin-KK with M chosen by μ, exactly as in the paper. */
export function kkAuto(s: Spectrum, cap: boolean, c = MU_LIMIT): KkFit {
  const max = Math.min(M_MAX, s.f.length - 1);
  let fit = kkFit(s, 1, cap);
  for (let M = 2; M <= max && fit.mu > c; M++) fit = kkFit(s, M, cap);
  return fit;
}

const size = (k: KkFit): number[] => k.dRe.map((v, i) => Math.hypot(v, k.dIm[i]!));

function median(a: number[]): number {
  const b = [...a].sort((x, y) => x - y);
  const m = b.length >> 1;
  return b.length === 0 ? 0 : b.length % 2 ? b[m]! : (b[m - 1]! + b[m]!) / 2;
}

/**
 * Relative noise of the data (1 σ of Z' or Z"): each point
 * against the cubic through its two neighbours on each side, evenly spaced on
 * the log-frequency axis. Var = (1 + (2·16 + 2·1)/36) σ²; the median of |x| is 0.6745 σ.
 */
export function noiseOf(s: Spectrum): number {
  const d: number[] = [];
  for (let i = 2; i < s.f.length - 2; i++) {
    const m = Math.hypot(s.re[i]!, s.im[i]!);
    for (const y of [s.re, s.im]) d.push(Math.abs(y[i]! - (4 * (y[i - 1]! + y[i + 1]!) - y[i - 2]! - y[i + 2]!) / 6) / m);
  }
  const smooth = median(d) / 0.6745 / Math.sqrt(1 + 34 / 36);
  // With few points per decade the cubic itself is off; then the residuals of a flexible Lin-KK model say more.
  const top = topM(s);
  const fit = kkFit(s, top, true);
  const res = median([...fit.dRe, ...fit.dIm].map(Math.abs)) / 0.6745 / Math.sqrt(1 - (top + 3) / (2 * s.f.length));
  return Math.min(smooth, res);
}

/** Most RC elements the check uses: 4 per decade, and no more than 2/3 of the number of points. */
function topM(s: Spectrum): number {
  const decades = Math.log10(s.f[0]! / s.f[s.f.length - 1]!);
  return Math.max(1, Math.min(M_MAX, Math.ceil(4 * decades) + 1, Math.floor((2 * s.f.length) / 3)));
}

export type KkVerdict = 'ok' | 'noisy' | 'outliers' | 'low' | 'high' | 'bad' | 'tooFew';

export interface KkResult {
  verdict: KkVerdict;
  /** low: consistent from this frequency up; high: consistent up to it. */
  bound_Hz: number | null;
  /** outliers: their frequencies. */
  outliers_Hz: number[];
  /** Allowed residual (fraction of |Z|) and the noise it comes from. */
  limit: number;
  noise: number;
  M: number;
  mu: number;
  f: number[];
  dRe: number[];
  dIm: number[];
}

interface Test {
  ok: boolean;
  fit: KkFit;
}

function test(s: Spectrum, limit: number): Test {
  const good = (k: KkFit): boolean => size(k).every((v) => v <= limit);
  const first = kkAuto(s, false);
  if (good(first)) return { ok: true, fit: first };
  const top = topM(s);
  let last = first;
  for (const cap of [false, true]) {
    for (const M of [Math.ceil(top / 2), Math.ceil((3 * top) / 4), top]) {
      const fit = kkFit(s, M, cap);
      if (good(fit)) return { ok: true, fit };
      last = fit;
    }
  }
  return { ok: false, fit: last };
}

const take = (s: Spectrum, keep: (i: number) => boolean): Spectrum => ({
  f: s.f.filter((_, i) => keep(i)),
  re: s.re.filter((_, i) => keep(i)),
  im: s.im.filter((_, i) => keep(i)),
  dropped: s.dropped,
});

/** Are the data consistent, and if not, where? */
export function kkCheck(s: Spectrum): KkResult {
  const N = s.f.length;
  const noise = N >= MIN_POINTS ? noiseOf(s) : 0;
  const limit = Math.max(LIMIT_MIN, NOISE_FACTOR * noise);
  const base = { bound_Hz: null, outliers_Hz: [], limit, noise };
  if (N < KK_MIN_POINTS || Math.log10(s.f[0]! / s.f[N - 1]!) < KK_MIN_DECADES) return { ...base, verdict: 'tooFew', M: 0, mu: 1, f: [], dRe: [], dIm: [] };
  const all = test(s, limit);
  const out = { ...base, M: all.fit.M, mu: all.fit.mu, f: [...s.f], dRe: all.fit.dRe, dIm: all.fit.dIm };
  if (all.ok) return { ...out, verdict: noise > NOISY ? 'noisy' : 'ok' };

  // One by one: the worst point each time.
  const maxOut = Math.max(2, Math.floor(0.05 * N));
  let rest = s;
  let fit = all.fit;
  let outliers: number[] | null = null;
  const removed: number[] = [];
  for (let k = 1; k <= maxOut && !outliers; k++) {
    const d = size(fit);
    const worst = d.indexOf(Math.max(...d));
    removed.push(rest.f[worst]!);
    rest = take(rest, (i) => i !== worst);
    const t = test(rest, limit);
    fit = t.fit;
    if (t.ok) outliers = removed;
  }
  // From one end: the fewest points to leave out, at most half of them.
  const most = Math.min(Math.floor(N / 2), N - KK_MIN_POINTS);
  const trim = (low: boolean): number => {
    for (let k = 1; k <= most; k++) if (test(take(s, (i) => (low ? i < N - k : i >= k)), limit).ok) return k;
    return Infinity;
  };
  const kLow = trim(true);
  const kHigh = trim(false);
  const best = Math.min(kLow, kHigh, outliers?.length ?? Infinity);
  if (best === Infinity) return { ...out, verdict: 'bad' };
  if (kLow === best) return { ...out, verdict: 'low', bound_Hz: s.f[N - 1 - kLow]! };
  if (kHigh === best) return { ...out, verdict: 'high', bound_Hz: s.f[kHigh]! };
  return { ...out, verdict: 'outliers', outliers_Hz: outliers! };
}
