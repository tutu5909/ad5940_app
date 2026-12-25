/** The peak analysis kept on a CV, DPV or SWV measurement, with the concentration typed in for the calibration line. */
import { findPeaks, PEAK_TECHS, type ManualPeak, type PeakResult, type PeakTech } from './peaks';

export const PEAKS_VERSION = 1;

/** What the sample contained: x of the calibration line. */
export interface Concentration {
  value: number;
  unit: string;
}

export interface PeakAnalysis extends PeakResult {
  kind: 'peaks';
  version: number;
  /** ISO time of the calculation. */
  created: string;
  concentration: Concentration | null;
}

export interface PeakTask {
  kind: 'peaks';
  tech: PeakTech;
  cols: Record<string, number[]>;
  /** CV cycle from 1; 0 = the last. */
  cycle: number;
  /** null: look for the peaks; else measure these. */
  manual: (ManualPeak & { manual?: boolean })[] | null;
  concentration: Concentration | null;
}

export function analysePeaks(task: PeakTask, now = new Date()): PeakAnalysis {
  return {
    kind: 'peaks',
    version: PEAKS_VERSION,
    created: now.toISOString(),
    concentration: task.concentration,
    ...findPeaks(task.tech, task.cols, { cycle: task.cycle, manual: task.manual }),
  };
}

// ---- reading from a file -----------------------------------------------------

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const count = (v: unknown): v is number => num(v) && Number.isInteger(v) && v >= 0;
const PEAK_NUMBERS = ['a_mV', 'b_mV', 'E_mV', 'height_nA', 'I_nA', 'area_nAmV', 'end_mV'];

function isPeak(p: unknown): boolean {
  return (
    obj(p) &&
    count(p.sweep) &&
    (p.dir === 1 || p.dir === -1) &&
    (p.base === 'chord' || p.base === 'tangent') &&
    PEAK_NUMBERS.every((k) => num(p[k])) &&
    (p.charge_nC === null || num(p.charge_nC)) &&
    Array.isArray(p.line) && p.line.length === 4 && p.line.every(num) &&
    (p.cut === undefined || (Array.isArray(p.cut) && p.cut.length === 2 && p.cut.every(num))) &&
    typeof p.manual === 'boolean' &&
    typeof p.edge === 'boolean'
  );
}

/** The peaks of a JSON file, or null when they are damaged. */
export function readPeaks(v: Record<string, unknown>, tech: string): PeakAnalysis | null {
  if (v.version !== PEAKS_VERSION || !(PEAK_TECHS as readonly string[]).includes(tech)) return null;
  const { peaks, pairs, sweeps } = v;
  if (!Array.isArray(peaks) || !peaks.every(isPeak)) return null;
  const n = peaks.length;
  if (!Array.isArray(pairs) || !pairs.every((p: unknown) => obj(p) && count(p.anodic) && p.anodic < n && count(p.cathodic) && p.cathodic < n && num(p.dE_mV) && num(p.E_half_mV) && num(p.ratio) && (p.nicholson === null || num(p.nicholson)) && typeof p.anodicFirst === 'boolean')) return null;
  if (!Array.isArray(sweeps) || !sweeps.every((s: unknown) => obj(s) && count(s.index) && num(s.from_mV) && num(s.to_mV))) return null;
  if (!count(v.cycle) || !count(v.cycles)) return null;
  const c = v.concentration;
  return {
    kind: 'peaks',
    version: PEAKS_VERSION,
    created: typeof v.created === 'string' ? v.created : '',
    concentration: obj(c) && num(c.value) && c.value >= 0 && typeof c.unit === 'string' ? { value: c.value, unit: c.unit.slice(0, 20) } : null,
    peaks: peaks as PeakAnalysis['peaks'],
    pairs: pairs as PeakAnalysis['pairs'],
    cycle: v.cycle,
    cycles: v.cycles,
    sweeps: sweeps as PeakAnalysis['sweeps'],
    dropped: count(v.dropped) ? v.dropped : 0,
  };
}
