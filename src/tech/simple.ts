/**
 * Helpers of the simple interface (ROADMAP A8, DECISIONS A-032): the
 * current range list instead of a number, durations in seconds instead of
 * milliseconds, the resistance of a linear I–E curve and the bias for EIS at
 * the open circuit potential. The form still stores and validates the
 * protocol values (ms, nA); these only convert what is shown.
 */
import type { Technique } from '../proto/protocol';
import { fmtSig } from '../format';
import { parseList } from './validate';
import { I_MAX_DEFAULT_nA } from './defs';

/** Current ranges offered in the simple interface: I_max_nA of ±1 µA … ±3 mA (tech.h TECH_I_MAX_LIMIT_nA = 3 mA). */
export const CURRENT_RANGES_nA = [1_000, 10_000, 100_000, 1_000_000, 3_000_000] as const;

/** "±1 µA", "±100 µA", "±3 mA"; with a decimal comma for Polish. */
export function rangeLabel(nA: number, decimalComma = false): string {
  const a = Math.abs(nA);
  const [v, u] = a >= 1e6 ? [a / 1e6, 'mA'] : a >= 1e3 ? [a / 1e3, 'µA'] : [a, 'nA'];
  const s = fmtSig(v, 4);
  return `±${decimalComma ? s.replace('.', ',') : s} ${u}`;
}

/** The range shown for an I_max_nA value as typed: '' is the firmware default. */
export function rangeValue(text: string): number | null {
  const t = text.trim();
  if (!t) return I_MAX_DEFAULT_nA;
  const v = Number(t.replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** Options of the range list: the standard ones, plus the present value when it is another one (set in the advanced interface). */
export function rangeOptions(text: string): number[] {
  const v = rangeValue(text);
  const list: number[] = [...CURRENT_RANGES_nA];
  if (v !== null && !list.includes(v)) list.push(v);
  return list.sort((a, b) => a - b);
}

/** Fields shown in seconds in the simple interface (the protocol takes ms). */
export const SECONDS_FIELDS: Partial<Record<Technique, readonly string[]>> = {
  ca: ['t_ms'],
  ocp: ['t_ms'],
  eis: ['t_equil_ms'],
};

export function inSeconds(tech: Technique, key: string): boolean {
  return SECONDS_FIELDS[tech]?.includes(key) ?? false;
}

const clean = (v: number): string => String(Number(v.toPrecision(12)));

/** "5000 10000" (ms) → "5 10" (s). Text that is not a number list stays as it is. */
export function msToS(text: string): string {
  if (!text.trim()) return '';
  const list = parseList(text);
  if (!list) return text;
  return list.map((v) => clean(v / 1000)).join(' ');
}

/** "5 1,5" (s) → "5000 1500" (ms). Text that is not a number list stays as it is (validation then marks it). */
export function sToMs(text: string): string {
  if (!text.trim()) return '';
  // One number may use a decimal comma ("1,5"); a list uses spaces or semicolons.
  const list = parseList(text.includes(';') || /\s/.test(text.trim()) ? text : text.replace(',', '.'));
  if (!list) return text;
  return list.map((v) => clean(Math.round(v * 1000 * 1000) / 1000)).join(' ');
}

/** Validation message variables of a field shown in seconds: the ms limits as s. */
export function secondsVars(vars: Record<string, string | number> | undefined): Record<string, string | number> {
  if (!vars || vars.unit !== 'ms') return vars ?? {};
  const s = (v: string | number): string | number => {
    const n = Number(v);
    return Number.isFinite(n) ? clean(n / 1000) : v;
  };
  return { ...vars, min: s(vars.min ?? ''), max: s(vars.max ?? ''), unit: 's' };
}

export interface LineFit {
  slope: number;
  intercept: number;
  /** Coefficient of determination, 1 = a straight line. */
  r2: number;
  n: number;
}

/** Least squares y = slope·x + intercept; null with fewer than 3 points or no spread in x. */
export function fitLine(x: readonly number[], y: readonly number[]): LineFit | null {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (!Number.isFinite(x[i]!) || !Number.isFinite(y[i]!)) continue;
    n++;
    sx += x[i]!;
    sy += y[i]!;
  }
  if (n < 3) return null;
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (!Number.isFinite(x[i]!) || !Number.isFinite(y[i]!)) continue;
    const dx = x[i]! - mx;
    const dy = y[i]! - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
  return { slope, intercept: my - slope * mx, r2, n };
}

/** Least R² for "the cell behaves like a resistor". */
export const RESISTOR_MIN_R2 = 0.999;

/**
 * Resistance of a linear I–E curve (the dummy cell's 10 kΩ): the slope of E
 * against I. E in mV over I in nA is 1e-3 V / 1e-9 A = 1e6 Ω.
 */
export function resistanceOf(E_mV: readonly number[], I_nA: readonly number[]): { R_ohm: number; r2: number } | null {
  const fit = fitLine(I_nA, E_mV);
  if (!fit || fit.slope <= 0) return null;
  return { R_ohm: fit.slope * 1e6, r2: fit.r2 };
}

/** OCP run before EIS at OCP (DECISIONS A-033): 10 s, a point every 100 ms. */
export const OCP_BEFORE_EIS = { t_ms: 10_000, dt_ms: 100 } as const;
/** The bias is the mean of the last 2 s of the OCP run. */
export const OCP_MEAN_WINDOW_ms = 2_000;

/** EIS bias from an OCP run (Measurement cols t_s, E_mV): mean E of the last windowMs, rounded to 1 mV; null without points. */
export function ocpBias(t_s: readonly number[], E_mV: readonly number[], windowMs = OCP_MEAN_WINDOW_ms): number | null {
  const n0 = Math.min(t_s.length, E_mV.length);
  const ok = (i: number): boolean => Number.isFinite(t_s[i]!) && Number.isFinite(E_mV[i]!);
  let tEnd = -Infinity;
  for (let i = 0; i < n0; i++) if (ok(i)) tEnd = Math.max(tEnd, t_s[i]!);
  if (!Number.isFinite(tEnd)) return null;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < n0; i++) {
    if (!ok(i) || t_s[i]! < tEnd - windowMs / 1000 - 1e-9) continue;
    sum += E_mV[i]!;
    n++;
  }
  // Math.round(-0.4) is -0: keep a plain 0.
  return Math.round(sum / n) + 0;
}
