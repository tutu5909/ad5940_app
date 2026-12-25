/** What an analysis leaves on a measurement: shown in the panel, drawn on the plots, saved in the JSON file. */
import type { Technique } from '../proto/protocol';
import { parseCircuit, readyCircuit, type CircuitId } from './circuit';
import { fitCircuit, type FitResult } from './eisFit';
import { kkCheck, type KkResult } from './linKK';
import { readPeaks, type PeakAnalysis } from './peakAnalysis';
import { spectrumOf, type FreqRange } from './spectrum';

export const ANALYSIS_VERSION = 1;

export interface EisAnalysis {
  kind: 'eis';
  version: number;
  /** ISO time of the calculation. */
  created: string;
  /** Part of the spectrum used for the fit; null = all of it. The data check always sees all points. */
  range: FreqRange | null;
  /** Points left out: no value or input over the range. */
  dropped: number;
  fit: FitResult;
  check: KkResult;
}

export type Analysis = EisAnalysis | PeakAnalysis;

export function eisOf(a: Analysis | null | undefined): EisAnalysis | null {
  return a?.kind === 'eis' ? a : null;
}

export function peaksOf(a: Analysis | null | undefined): PeakAnalysis | null {
  return a?.kind === 'peaks' ? a : null;
}

export interface EisTask {
  kind: 'eis';
  cols: Record<string, number[]>;
  circuit: CircuitId;
  code: string;
  range: FreqRange | null;
}

/** The whole EIS analysis: data check and fit. Pure; runs in the worker. */
export function analyseEis(task: EisTask, now = new Date()): EisAnalysis {
  const all = spectrumOf(task.cols);
  const part = task.range ? spectrumOf(task.cols, task.range) : all;
  return {
    kind: 'eis',
    version: ANALYSIS_VERSION,
    created: now.toISOString(),
    range: task.range,
    dropped: all.dropped,
    fit: fitCircuit(part, task.circuit, task.code),
    check: kkCheck(all),
  };
}

export type FitQuality = 'good' | 'fair' | 'poor';

/** How well the circuit follows the data: against 1 % and 3 % of |Z|, or against the noise when that is larger. */
export function fitQuality(a: EisAnalysis): FitQuality {
  const { rms } = a.fit;
  const { noise } = a.check;
  if (rms <= Math.max(0.01, 1.5 * noise)) return 'good';
  if (rms <= Math.max(0.03, 3 * noise)) return 'fair';
  return 'poor';
}

// ---- reading from a file -----------------------------------------------------

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nums = (v: unknown): v is number[] => Array.isArray(v) && v.every(num);

/** The analysis of a JSON file, or null when there is none or it is damaged (the data load anyway). */
export function readAnalysis(v: unknown, tech: Technique): Analysis | null {
  if (obj(v) && v.kind === 'peaks') return readPeaks(v, tech);
  if (!obj(v) || v.version !== ANALYSIS_VERSION || v.kind !== 'eis' || tech !== 'eis') return null;
  const { fit, check, range } = v;
  if (!obj(fit) || !obj(check)) return null;
  try {
    const c = parseCircuit(String(fit.code));
    const ready = readyCircuit(fit.circuit as CircuitId);
    if (fit.circuit !== 'custom' && ready?.code !== c.code) return null;
    if (!Array.isArray(fit.params) || fit.params.length !== c.params.length) return null;
    const ok = fit.params.every(
      (p: unknown, i) =>
        obj(p) && p.name === c.params[i]!.name && p.kind === c.params[i]!.kind && typeof p.symbol === 'string' && typeof p.unit === 'string' && num(p.value) && p.value > 0 && (p.se === null || num(p.se)) && (p.problem === null || PROBLEMS.includes(String(p.problem))) && (p.apex_Hz === undefined || num(p.apex_Hz)),
    );
    if (!ok) return null;
  } catch {
    return null;
  }
  if (![fit.rms, fit.chi2, fit.points, fit.f_min_Hz, fit.f_max_Hz, fit.starts, fit.startsAgree].every(num) || !((fit.f_min_Hz as number) > 0)) return null;
  if (!Array.isArray(fit.derived) || !fit.derived.every((d: unknown) => obj(d) && num(d.value) && typeof d.symbol === 'string' && typeof d.unit === 'string')) return null;
  if (!Array.isArray(fit.correlated) || !fit.correlated.every((d: unknown) => obj(d) && num(d.r) && typeof d.a === 'string' && typeof d.b === 'string')) return null;
  if (!VERDICTS.includes(String(check.verdict)) || ![check.limit, check.noise, check.M, check.mu].every(num)) return null;
  if (!(check.bound_Hz === null || num(check.bound_Hz)) || ![check.outliers_Hz, check.f, check.dRe, check.dIm].every(nums)) return null;
  const lim = (x: unknown): number | null => (num(x) ? x : null);
  return {
    kind: 'eis',
    version: ANALYSIS_VERSION,
    created: typeof v.created === 'string' ? v.created : '',
    range: obj(range) ? { min_Hz: lim(range.min_Hz), max_Hz: lim(range.max_Hz) } : null,
    dropped: num(v.dropped) ? v.dropped : 0,
    fit: fit as unknown as FitResult,
    check: check as unknown as KkResult,
  };
}

const PROBLEMS = ['noEffect', 'uncertain', 'limit', 'ambiguous', 'extrapolated'];
const VERDICTS = ['ok', 'noisy', 'outliers', 'low', 'high', 'bad', 'tooFew'];
