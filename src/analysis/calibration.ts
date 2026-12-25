/**
 * Calibration line: signal y against concentration x.
 *
 * Least squares y = a + b x. Limits of detection and quantification from the
 * scatter around the line and its slope, ICH Q2(R1), sections 6.3 and 7.3:
 * LOD = 3.3 σ/S, LOQ = 10 σ/S, with σ = residual standard deviation of the
 * regression line and S = its slope.
 */
export const LOD_FACTOR = 3.3;
export const LOQ_FACTOR = 10;
/** ICH Q2(R1), section 2: at least 5 concentrations for linearity. */
export const MIN_LEVELS = 5;

export interface CalPoint {
  x: number;
  y: number;
}

export type CalWarning = 'levels' | 'lodAboveLowest' | 'slope';

export interface Calibration {
  n: number;
  /** Number of different concentrations. */
  levels: number;
  slope: number;
  intercept: number;
  /** Standard errors. */
  slopeSe: number;
  interceptSe: number;
  r2: number;
  /** Residual standard deviation, n − 2 degrees of freedom. */
  s: number;
  lod: number;
  loq: number;
  warnings: CalWarning[];
}

/** null: fewer than 3 points or 2 different concentrations, or a flat line. */
export function calibrate(points: readonly CalPoint[]): Calibration | null {
  const p = points.filter((v) => Number.isFinite(v.x) && Number.isFinite(v.y) && v.x >= 0);
  const n = p.length;
  const levels = new Set(p.map((v) => v.x)).size;
  if (n < 3 || levels < 2) return null;
  const mx = p.reduce((a, v) => a + v.x, 0) / n;
  const my = p.reduce((a, v) => a + v.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const v of p) {
    sxx += (v.x - mx) ** 2;
    sxy += (v.x - mx) * (v.y - my);
    syy += (v.y - my) ** 2;
  }
  const slope = sxy / sxx;
  if (!Number.isFinite(slope) || slope === 0 || !(syy > 0)) return null;
  const intercept = my - slope * mx;
  const ss = p.reduce((a, v) => a + (v.y - intercept - slope * v.x) ** 2, 0);
  // Miller, Miller, Statistics and Chemometrics for Analytical Chemistry, section 5.5.
  const s = Math.sqrt(ss / (n - 2));
  const slopeSe = s / Math.sqrt(sxx);
  const lod = (LOD_FACTOR * s) / Math.abs(slope);
  const lowest = Math.min(...p.filter((v) => v.x > 0).map((v) => v.x));
  const warnings: CalWarning[] = [];
  if (levels < MIN_LEVELS) warnings.push('levels');
  // Below twice its standard error the slope cannot be told from zero.
  if (Math.abs(slope) < 2 * slopeSe) warnings.push('slope');
  if (lod > lowest) warnings.push('lodAboveLowest');
  return {
    n,
    levels,
    slope,
    intercept,
    slopeSe,
    interceptSe: s * Math.sqrt(1 / n + (mx * mx) / sxx),
    r2: 1 - ss / syy,
    s,
    lod,
    loq: (LOQ_FACTOR * s) / Math.abs(slope),
    warnings,
  };
}
