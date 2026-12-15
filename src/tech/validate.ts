/**
 * Validation of technique parameters before sending, with the same rules
 * as the firmware (ad5940_firmware src/tech/tech.c, tech_parse and helpers;
 * src/tech/eis.c eis_n_points). Also estimates the number of points and the
 * duration, as the firmware's ack will report them.
 */
import type { Params, Technique } from '../proto/protocol';
import {
  CA_MAX_STEPS,
  DURATION_MAX_ms,
  E_LIMIT_mV,
  EIS_DE0_I_MAX_nA,
  EIS_MAX_POINTS,
  EIS_PPD_DEFAULT,
  E_STEP_MIN_mV,
  T_MIN_ms,
  T_STEP_MAX_ms,
  TECHS,
  type FieldDef,
} from './defs';

export interface FieldError {
  param: string;
  /** i18n key (v.*) and its variables. */
  key: string;
  vars?: Record<string, string | number>;
}

export interface Validation {
  ok: boolean;
  params: Params;
  errors: FieldError[];
  nPoints?: number;
  durationMs?: number;
}

/** Number as typed: "1.5", "1,5" (Polish decimal comma), "1e3", " -200 ".
 *  Spaces inside ("1000 1000") are an error, not a thousands separator. */
export function parseNum(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** List of numbers: "100; -100; 0" or "100, -100, 0" (with "." decimals) or spaces. */
export function parseList(text: string): number[] | null {
  const t = text.trim();
  if (!t) return [];
  // Separator: ";" if present, else "," when no decimal commas are possible, else spaces.
  const parts = t.includes(';') ? t.split(';') : t.split(/[\s,]+/);
  const out: number[] = [];
  for (const p of parts) {
    if (!p.trim()) continue;
    const v = parseNum(p);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

/** Round like the firmware: floor(v + 0.5) (tech.c round_half_up). */
const roundHalfUp = (v: number): number => Math.floor(v + 0.5);
const uV = (mV: number): number => roundHalfUp(mV * 1000);

export function fmtLimit(v: number): string {
  if (Math.abs(v) >= 1000 || Number.isInteger(v)) return String(Math.round(v * 1000) / 1000);
  return String(Number(v.toPrecision(4)));
}

function rangeErr(f: FieldDef): FieldError {
  return { param: f.key, key: 'v.range', vars: { min: fmtLimit(f.min ?? -Infinity), max: fmtLimit(f.max ?? Infinity), unit: f.unit } };
}

/** CV vertices: E_start, V1, (V2, V1) × (cycles − 1), V2, E_end; else E_start, E_end (tech.c vertex). */
export function vertices(tech: Technique, p: Record<string, number>): number[] {
  const start = uV(p.E_start_mV!);
  if (tech !== 'cv') return [start, uV(p.E_end_mV!)];
  const v1 = uV(p.E_v1_mV!);
  const v2 = uV(p.E_v2_mV!);
  const end = p.E_end_mV === undefined ? start : uV(p.E_end_mV);
  const cycles = p.cycles ?? 1;
  const out = [start, v1];
  for (let j = 0; j < 2 * cycles - 1; j++) out.push(j % 2 === 0 ? v2 : v1);
  out.push(end);
  return out;
}

/** Staircase points (tech.c stair_points): 1 + Σ ceil(|ΔE| / step) over segments. */
export function stairPoints(vs: number[], stepUv: number): number {
  let n = 1;
  for (let i = 0; i + 1 < vs.length; i++) n += Math.ceil(Math.abs(vs[i + 1]! - vs[i]!) / stepUv);
  return n;
}

/** EIS points (eis.c eis_n_points). */
export function eisPoints(fStart: number, fEnd: number, ppd: number): number {
  const decades = Math.abs(Math.log10(fEnd / fStart));
  return Math.ceil(decades * ppd - 1e-6) + 1;
}

export function validate(tech: Technique, values: Record<string, string>): Validation {
  const def = TECHS[tech];
  const errors: FieldError[] = [];
  const params: Params = {};
  const num: Record<string, number> = {};
  const lists: Record<string, number[]> = {};

  // 1. Each field on its own: presence, type, range.
  for (const f of def.fields) {
    const raw = (values[f.key] ?? '').trim();
    if (!raw) {
      if (f.required) errors.push({ param: f.key, key: 'v.required' });
      continue;
    }
    if (f.kind === 'enum') {
      if (!f.options?.includes(raw)) errors.push({ param: f.key, key: 'v.option', vars: { options: (f.options ?? []).join(', ') } });
      else params[f.key] = raw;
      continue;
    }
    if (f.kind === 'list') {
      const list = parseList(raw);
      if (list === null || list.length === 0) {
        errors.push({ param: f.key, key: 'v.list' });
        continue;
      }
      if (list.length > CA_MAX_STEPS) {
        errors.push({ param: f.key, key: 'v.listLen', vars: { max: CA_MAX_STEPS } });
        continue;
      }
      if (list.some((v) => v < (f.min ?? -Infinity) || v > (f.max ?? Infinity))) {
        errors.push(rangeErr(f));
        continue;
      }
      lists[f.key] = list;
      params[f.key] = list.length === 1 ? list[0]! : list;
      continue;
    }
    const v = parseNum(raw);
    if (v === null) {
      errors.push({ param: f.key, key: 'v.number' });
      continue;
    }
    if (f.kind === 'int' && !Number.isInteger(v)) {
      errors.push({ param: f.key, key: 'v.int' });
      continue;
    }
    if (v < (f.min ?? -Infinity) || v > (f.max ?? Infinity)) {
      errors.push(rangeErr(f));
      continue;
    }
    num[f.key] = v;
    params[f.key] = v;
  }
  const res: Validation = { ok: false, params, errors };
  if (errors.length) return res;

  // 2. Rules between fields and the plan (tech.c parse_*).
  const fail = (param: string, key: string, vars?: Record<string, string | number>): Validation => {
    errors.push({ param, key, ...(vars ? { vars } : {}) });
    return res;
  };
  const finish = (nPoints: number, durationMs?: number): Validation => {
    res.nPoints = nPoints;
    // The ack rounds the duration up to whole ms (ad5940_firmware src/proto/proto.c).
    if (durationMs !== undefined) res.durationMs = Math.ceil(Math.round(durationMs * 1000) / 1000);
    res.ok = true;
    return res;
  };

  switch (tech) {
    case 'ocp': {
      const tUs = roundHalfUp(num.t_ms! * 1000);
      const dtUs = roundHalfUp(num.dt_ms! * 1000);
      if (dtUs > tUs) return fail('dt_ms', 'v.dtLonger');
      const n = Math.floor(tUs / dtUs);
      return finish(n, (n * dtUs) / 1000);
    }
    case 'ca': {
      const Es = lists.E_mV!;
      const ts = lists.t_ms!;
      if (ts.length !== Es.length) return fail('t_ms', 'v.listMatch');
      const dt = num.dt_ms!;
      const dtUs = roundHalfUp(dt * 1000);
      let total = 0;
      let points = 0;
      for (const t of ts) {
        if (t < dt) return fail('t_ms', 'v.caT');
        const tUs = roundHalfUp(t * 1000);
        total += tUs;
        points += Math.floor(tUs / dtUs);
      }
      if (total > DURATION_MAX_ms * 1000) return fail('t_ms', 'v.duration');
      return finish(points, total / 1000);
    }
    case 'cv':
    case 'lsv':
    case 'dpv':
    case 'swv': {
      const vs = vertices(tech, num);
      const stepUv = uV(num.E_step_mV!);
      const n = stairPoints(vs, stepUv);
      if (n < 2) return fail(tech === 'cv' ? 'E_v1_mV' : 'E_end_mV', 'v.noChange');
      let periodUs: number;
      if (tech === 'cv' || tech === 'lsv') {
        const tUs = (stepUv * 1000) / num.rate_mV_s!;
        if (!(tUs >= T_MIN_ms * 1000 && tUs <= T_STEP_MAX_ms * 1000)) return fail('rate_mV_s', 'v.stepTime', { min: T_MIN_ms, max: T_STEP_MAX_ms / 1000 });
        periodUs = roundHalfUp(tUs);
      } else {
        const hi = Math.max(vs[0]!, vs[1]!);
        const lo = Math.min(vs[0]!, vs[1]!);
        let up: number;
        let down: number;
        let param: string;
        if (tech === 'dpv') {
          const pulseUv = uV(num.E_pulse_mV!);
          if (Math.abs(pulseUv) < E_STEP_MIN_mV * 1000) return fail('E_pulse_mV', 'v.pulseMin', { min: E_STEP_MIN_mV });
          const tpUs = roundHalfUp(num.t_pulse_ms! * 1000);
          periodUs = roundHalfUp(num.t_period_ms! * 1000);
          if (periodUs < tpUs + T_MIN_ms * 1000) return fail('t_period_ms', 'v.periodMin', { min: T_MIN_ms });
          up = Math.max(pulseUv, 0);
          down = Math.max(-pulseUv, 0);
          param = 'E_pulse_mV';
        } else {
          const ampUv = uV(num.E_amp_mV!);
          periodUs = 2 * roundHalfUp(1e6 / (2 * num.f_Hz!));
          up = ampUv;
          down = ampUv;
          param = 'E_amp_mV';
        }
        if (hi + up > E_LIMIT_mV * 1000 || lo - down < -E_LIMIT_mV * 1000) return fail(param, 'v.pulseRange', { limit: E_LIMIT_mV });
      }
      const durationUs = n * periodUs;
      if (durationUs > DURATION_MAX_ms * 1000) return fail(tech === 'dpv' ? 't_period_ms' : tech === 'swv' ? 'f_Hz' : 'rate_mV_s', 'v.duration');
      return finish(n, durationUs / 1000);
    }
    case 'eis': {
      const ppd = num.ppd ?? EIS_PPD_DEFAULT;
      const eDc = Math.abs(num.E_dc_mV ?? 0);
      const eAc = num.E_ac_mV ?? 10;
      // Peak of the sine on top of E_dc (D-050). The firmware checks its quantised amplitude.
      if (eDc + Math.SQRT2 * eAc > E_LIMIT_mV) return fail('E_ac_mV', 'v.eisPeak', { limit: E_LIMIT_mV });
      const n = eisPoints(num.f_start_Hz!, num.f_end_Hz!, ppd);
      if (n > EIS_MAX_POINTS) return fail('ppd', 'v.eisPoints', { max: EIS_MAX_POINTS, n });
      if (params.we === 'de0' && (num.I_max_nA ?? 100_000) > EIS_DE0_I_MAX_nA) return fail('I_max_nA', 'v.de0Imax', { max: EIS_DE0_I_MAX_nA });
      // Duration depends on the DFT plan of each frequency: the ack reports it.
      return finish(n);
    }
  }
  return res;
}
