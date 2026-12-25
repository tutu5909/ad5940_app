/**
 * The measurements of one technique as standards for a calibration line
 * (ROADMAP A10): which concentration each has, and the signal of its peak at
 * the potential of the chosen one.
 */
import { calibrate, type Calibration } from '../analysis/calibration';
import type { Peak } from '../analysis/peaks';
import { peaksOf } from '../analysis/result';
import type { Measurement } from './measurement';

/** A peak of another measurement counts as the same one this close to it. */
export const SAME_PEAK_mV = 100;

export type Quantity = 'height' | 'area';

/** Units of concentration: family (only units of one family convert) and factor. */
export const CONC_UNITS: Record<string, ['mol' | 'mass', number]> = {
  nM: ['mol', 1e-9],
  'µM': ['mol', 1e-6],
  mM: ['mol', 1e-3],
  M: ['mol', 1],
  'ng/L': ['mass', 1e-9],
  'µg/L': ['mass', 1e-6],
  'mg/L': ['mass', 1e-3],
  'g/L': ['mass', 1],
};

/** The value in another unit; null when the units do not convert (molar against mass). */
export function convert(value: number, from: string, to: string): number | null {
  if (from === to) return value;
  const a = CONC_UNITS[from];
  const b = CONC_UNITS[to];
  // 12 digits: 0.1 mM must be 100 µM, not 100.00000000000001.
  return a && b && a[0] === b[0] ? Number(((value * a[1]) / b[1]).toPrecision(12)) : null;
}

export interface CalRow {
  m: Measurement;
  /** Concentration in the unit of the set; null: not given, or its unit does not convert. */
  x: number | null;
  /** Size of the peak: nA, nA·mV or nC, always positive; null: no peak there. */
  y: number | null;
  peak: Peak | null;
  status: 'used' | 'empty' | 'noPeak' | 'unit';
}

export interface CalSet {
  rows: CalRow[];
  line: Calibration | null;
}

/** The peak nearest to the wanted potential, in the same direction. */
export function matchPeak(peaks: Peak[], ref: Pick<Peak, 'dir' | 'E_mV'>): Peak | null {
  let best: Peak | null = null;
  for (const p of peaks) {
    const d = Math.abs(p.E_mV - ref.E_mV);
    if (p.dir === ref.dir && d <= SAME_PEAK_mV && (!best || d < Math.abs(best.E_mV - ref.E_mV))) best = p;
  }
  return best;
}

export function signalOf(p: Peak, q: Quantity): number {
  return Math.abs(q === 'height' ? p.height_nA : (p.charge_nC ?? p.area_nAmV));
}

export function calibrationSet(ms: Measurement[], ref: Pick<Peak, 'dir' | 'E_mV'> | null, quantity: Quantity, unit: string): CalSet {
  const rows = ms.map((m): CalRow => {
    const a = peaksOf(m.analysis);
    const c = a?.concentration ?? null;
    const x = c ? convert(c.value, c.unit, unit) : null;
    const peak = a && ref ? matchPeak(a.peaks, ref) : null;
    return { m, x, y: peak ? signalOf(peak, quantity) : null, peak, status: !c ? 'empty' : x === null ? 'unit' : peak ? 'used' : 'noPeak' };
  });
  return { rows, line: calibrate(rows.filter((r) => r.status === 'used').map((r) => ({ x: r.x!, y: r.y! }))) };
}

/** Concentration read from the line; null when the signal lies below it at zero. */
export function fromLine(line: Calibration, y: number): number | null {
  const x = (y - line.intercept) / line.slope;
  return Number.isFinite(x) && x >= 0 ? x : null;
}
