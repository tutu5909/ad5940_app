/**
 * Technique parameters and timelines of the demo device: a port of the
 * firmware (ad5940_firmware src/tech/tech.c tech_parse/tech_next, src/tech/eis.c),
 * with the same checks, error messages, current ranges, warnings and event
 * times. The app's own validation (src/tech/validate.ts) is a separate,
 * friendlier copy of the rules; tests/demo.test.ts checks both against the
 * answers recorded from the SIM firmware.
 */
import { lpdacQuantize } from './model';

const f32 = Math.fround;
const roundHalfUp = (v: number): number => Math.floor(v + 0.5);

/* ---- constants (src/tech/tech.h) -------------------------------------------- */

export const TECH_E_LIMIT_uV = 1_000_000;
export const TECH_E_STEP_MIN_uV = 538;
export const TECH_E_STEP_MAX_uV = 100_000;
export const TECH_E_AMP_MAX_uV = 250_000;
export const TECH_T_MIN_us = 2000;
export const TECH_T_STEP_MAX_us = 60_000_000;
export const TECH_DURATION_MAX_us = 24 * 3600 * 1_000_000;
export const TECH_CA_MAX_STEPS = 8;
export const TECH_CYCLES_MAX = 100;
export const TECH_I_MAX_DEFAULT_nA = 100_000;
export const TECH_I_MAX_LIMIT_nA = 3_000_000;
export const TECH_ADC_FS_uV = 900_000;
export const TECH_ADC_USE_pct = 80;
export const TECH_C20_pF = 100_000;
export const TECH_C23_pF = 220_000;
export const TECH_SETTLE_TAUS = 5;
export const TECH_LP_RTIA_LOW_ACC_OHM = 200;

/** LPTIA gain resistors and their codes (tech.c k_rtia). */
export const LP_RTIA: readonly { ohm: number; code: number }[] = [
  200, 1000, 2000, 3000, 4000, 6000, 8000, 10000, 12000, 16000, 20000, 24000, 30000, 32000, 40000, 48000, 64000, 85000, 96000,
  100000, 120000, 128000, 160000, 196000, 256000, 512000,
].map((ohm, i) => ({ ohm, code: i + 1 }));

/** TIARF resistors, ascending (tech.c k_rf). */
const RF_OHM = [20000, 100000, 200000, 400000, 600000, 1000000];

const V_USE_nV = ((TECH_ADC_FS_uV * TECH_ADC_USE_pct) / 100) * 1000;

export type DemoTech = 'ocp' | 'ca' | 'cv' | 'lsv' | 'dpv' | 'swv' | 'eis';
export const DEMO_TECHS: readonly DemoTech[] = ['ocp', 'ca', 'cv', 'lsv', 'dpv', 'swv', 'eis'];

/** Allowed parameters per technique (tech.c k_keys_*). */
export const TECH_KEYS: Record<DemoTech, readonly string[]> = {
  ocp: ['t_ms', 'dt_ms'],
  ca: ['E_mV', 't_ms', 'dt_ms', 'I_max_nA'],
  cv: ['E_start_mV', 'E_v1_mV', 'E_v2_mV', 'E_end_mV', 'E_step_mV', 'rate_mV_s', 'cycles', 'I_max_nA'],
  lsv: ['E_start_mV', 'E_end_mV', 'E_step_mV', 'rate_mV_s', 'I_max_nA'],
  dpv: ['E_start_mV', 'E_end_mV', 'E_step_mV', 'E_pulse_mV', 't_pulse_ms', 't_period_ms', 'I_max_nA'],
  swv: ['E_start_mV', 'E_end_mV', 'E_step_mV', 'E_amp_mV', 'f_Hz', 'I_max_nA'],
  eis: ['f_start_Hz', 'f_end_Hz', 'ppd', 'E_dc_mV', 'E_ac_mV', 'I_max_nA', 'we', 't_equil_ms'],
};

export function pickRtia(I_max_nA: number): { ohm: number; code: number } | null {
  for (let i = LP_RTIA.length - 1; i >= 0; i--) if (I_max_nA * LP_RTIA[i]!.ohm <= V_USE_nV) return LP_RTIA[i]!;
  return null;
}

export function pickRf(interval_us: number): number {
  let rf = RF_OHM[0]!;
  for (const ohm of RF_OHM) {
    const tau_us = Math.floor((ohm * TECH_C23_pF) / 1e6);
    if (TECH_SETTLE_TAUS * tau_us <= interval_us) rf = ohm;
  }
  return rf;
}

/* ---- EIS helpers (src/tech/eis.h, eis.c) ------------------------------------ */

export const EIS_F_MIN_Hz = 0.1;
export const EIS_F_MAX_Hz = 200000;
export const EIS_F_HP_Hz = 80000;
export const EIS_SYSCLK_Hz = 16_000_000;
export const EIS_RCAL_ohm = 10000;
const EIS_WG_FS_mVpp = f32(808.8);
const EIS_WG_AMP_FS = 2047;
const EIS_WG_AMP_MAX = 1536;
export const EIS_E_AC_MIN_uV = 1000;
export const EIS_E_AC_MAX_uV = 100000;
export const EIS_E_AC_DEFAULT_uV = 10000;
export const EIS_PPD_MAX = 50;
export const EIS_PPD_DEFAULT = 10;
export const EIS_MAX_POINTS = 128;
export const EIS_T_EQUIL_MAX_us = 600_000_000;
export const EIS_T_OVH_us = 2000;
export const EIS_LPDAC_SETTLE_us = 2_000_000;
const EIS_RCAL_WARN_uV = 4500;
const EIS_PERIODS_MIN = 3;
const EIS_F_DEV_MAX = 0.05;

export function eisCellWaitUs(E_dc_uV: number, t_equil_us: number): number {
  const moves = lpdacQuantize(E_dc_uV) !== lpdacQuantize(0);
  return moves && t_equil_us < EIS_LPDAC_SETTLE_us ? EIS_LPDAC_SETTLE_us : t_equil_us;
}

export function eisNPoints(fStart: number, fEnd: number, ppd: number): number {
  if (ppd === 0 || !(fStart > 0) || !(fEnd > 0)) return 0;
  const decades = Math.abs(Math.log10(fEnd / fStart));
  return Math.ceil(decades * ppd - 1e-6) + 1;
}

/** Frequency of point k (float, as eis_freq_Hz). */
export function eisFreqHz(fStart: number, fEnd: number, n: number, k: number): number {
  if (n <= 1 || k === 0) return fStart;
  if (k >= n - 1) return fEnd;
  const span = Math.log10(fEnd / fStart);
  return f32(fStart * Math.pow(10, (span * k) / (n - 1)));
}

const DFT_N = [4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384];
const SINC2_OSR = [1, 22, 44, 89, 178, 267, 533, 640, 667, 800, 889, 1067, 1333];

export interface DftPlan {
  hp: boolean;
  nDft: number;
  decim: number;
  adcRate_Hz: number;
  tDft_us: number;
}

/** Filter and DFT length for f_Hz (eis_dft_plan; ad5940lib AD5940_GetFreqParameters). f_Hz is a float. */
export function eisDftPlan(f_Hz: number): DftPlan {
  // [sinc3 = true / sinc2+notch = false, sinc3 osr, sinc2 code, dft code]
  let sinc3 = false;
  let s3 = 4;
  let s2code = 11;
  let num = 12;
  if (f_Hz >= 20000) {
    sinc3 = true;
    s3 = 2;
    num = 11;
  } else if (f_Hz < 0.51) {
    s2code = 6;
    num = 11;
  } else {
    let found = false;
    for (let i = 0; i < SINC2_OSR.length && !found; i++) {
      const n1 = SINC2_OSR[i]! * 4;
      if (f32(800000 / n1) < f32(f_Hz * 10) && f_Hz < 20000) continue;
      for (let j = 8; j < DFT_N.length; j++) {
        const cycles = Math.trunc(f32(f32(f32(f_Hz * n1) * DFT_N[j]!) / 800000));
        if (cycles < 8) continue;
        if (n1 === 4) {
          sinc3 = true;
          s3 = 4;
        } else {
          sinc3 = false;
          s3 = 4;
          s2code = i - 1;
        }
        num = j;
        found = true;
        break;
      }
    }
  }
  const hp = f_Hz >= EIS_F_HP_Hz;
  const adcRate_Hz = hp ? 1_600_000 : 800_000;
  const nDft = DFT_N[num]!;
  const decim = s3 * (sinc3 ? 1 : SINC2_OSR[s2code + 1]!);
  return { hp, nDft, decim, adcRate_Hz, tDft_us: Math.ceil((nDft * decim * 1e6) / adcRate_Hz) };
}

export function eisDftTimeUs(f_Hz: number): number {
  return eisDftPlan(f_Hz).tDft_us + EIS_T_OVH_us;
}

const GAINS = [f32(0.05), f32(0.25), f32(0.4), 2];

/** rms amplitude the waveform generator really makes for E_ac_rms_uV (eis_amp_plan), or null. */
export function eisAmpUv(E_ac_rms_uV: number): number | null {
  if (E_ac_rms_uV <= 0) return null;
  const vpp_mV = (E_ac_rms_uV / 1000) * 2 * Math.SQRT2;
  for (const g of GAINS) {
    const lsb = f32(EIS_WG_FS_mVpp * g) / EIS_WG_AMP_FS;
    const code = Math.floor(vpp_mV / lsb + 0.5);
    if (code >= 1 && code <= EIS_WG_AMP_MAX) return Math.floor(((code * lsb) / (2 * Math.SQRT2)) * 1000 + 0.5);
  }
  return null;
}

function hannDcLeak(x: number): number {
  const d = Math.abs(1 - x * x);
  if (x <= 0 || d < 1e-9) return 1;
  return Math.abs(Math.sin(Math.PI * x)) / (Math.PI * x * d);
}

const EIS_K_SPAN = 4;
const EIS_LEAK_OK = 3.5e-6;

/** Frequency the generator really makes for f_req (eis_point, S2 silicon), or null. */
export function eisPointHz(f_req: number, s2 = true): number | null {
  const bits = s2 ? 30 : 26;
  const fcwReq = Math.trunc(f32(f32(f32(f_req * 2 ** bits) / EIS_SYSCLK_Hz) + 0.5));
  if (!(f_req > 0) || fcwReq === 0) return null;
  const pl = eisDftPlan(f_req);
  const win_s = (pl.nDft * pl.decim) / pl.adcRate_Hz;
  const step_Hz = EIS_SYSCLK_Hz / 2 ** bits;
  const perStep = step_Hz * win_s;
  const fcwMax = s2 ? 0xffffff : 0xfffff;
  let k0 = Math.floor(f_req * win_s + 0.5);
  if (k0 < EIS_PERIODS_MIN) k0 = EIS_PERIODS_MIN;
  const best = { fcw: 0, leak: 0, dev: 0 };
  const tryFcw = (fcw: number): void => {
    const f = fcw * step_Hz;
    const dev = Math.abs(f - f_req);
    const leak = Math.max(hannDcLeak(f * win_s), EIS_LEAK_OK);
    if (best.fcw === 0 || leak < best.leak || (leak === best.leak && dev < best.dev)) Object.assign(best, { fcw, leak, dev });
  };
  let snap = Math.floor(k0 / perStep + 0.5);
  snap = snap < 1 ? 1 : snap > fcwMax ? fcwMax : snap;
  tryFcw(snap);
  for (let dk = -EIS_K_SPAN; dk <= EIS_K_SPAN && best.leak > EIS_LEAK_OK; dk++) {
    const k = k0 + dk;
    if (k < EIS_PERIODS_MIN) continue;
    const lo = Math.floor(k / perStep);
    for (let fcw = lo; fcw <= lo + 1; fcw++) {
      if (fcw >= 1 && fcw <= fcwMax && Math.abs(fcw * step_Hz - f_req) <= EIS_F_DEV_MAX * f_req) tryFcw(fcw);
    }
  }
  return f32((best.fcw * EIS_SYSCLK_Hz) / 2 ** bits);
}

/** HSTIA ranges for SE0 and DE0 (eis.c k_hs_rtia). */
const HS_RTIA: readonly [number, number][] = [
  [200, 0],
  [1000, 1100],
  [5000, 5100],
  [10000, 10100],
  [20000, 20100],
  [40000, 40100],
  [80000, 80100],
  [160000, 160100],
];

export function eisPickRtia(I_max_nA: number, de0: boolean): number | null {
  for (let i = HS_RTIA.length - 1; i >= 0; i--) {
    const ohm = HS_RTIA[i]![de0 ? 1 : 0];
    if (ohm !== 0 && I_max_nA * ohm <= V_USE_nV) return ohm;
  }
  return null;
}

export function eisRcalPeakNa(E_ac_rms_uV: number): number {
  return Math.ceil((Math.SQRT2 * E_ac_rms_uV * 1000) / EIS_RCAL_ohm);
}

/* ---- parsing (tech_parse) ------------------------------------------------- */

export interface Plan {
  kind: DemoTech;
  n_points: number;
  duration_us: number;
  warn: string | null;
  I_max_nA: number;
  rtia_ohm: number;
  rtia_code: number;
  rf_ohm: number;
  I_fs_nA: number;
  // OCP, CA
  t_sample_us: number;
  steps: { E_uV: number; t_us: number }[];
  // sweeps
  E_start_uV: number;
  E_v1_uV: number;
  E_v2_uV: number;
  E_end_uV: number;
  E_step_uV: number;
  cycles: number;
  t_step_us: number;
  t_pulse_us: number;
  E_amp_uV: number;
  // EIS
  f_start_Hz: number;
  f_end_Hz: number;
  ppd: number;
  E_dc_uV: number;
  E_ac_uV: number;
  t_equil_us: number;
  we: 'se0' | 'de0';
}

export class ParamError extends Error {
  constructor(
    readonly param: string | null,
    msg: string,
  ) {
    super(msg);
  }
}

type Args = Record<string, unknown>;

function fail(param: string | null, msg: string): never {
  throw new ParamError(param, msg);
}

function num(a: Args, key: string, required: boolean, def: number, lo: number, hi: number, rangeMsg: string): number {
  const v = a[key];
  if (v === undefined) {
    if (required) fail(key, 'missing');
    return def;
  }
  if (typeof v !== 'number') fail(key, 'must be a number');
  if (!(v >= lo && v <= hi)) fail(key, rangeMsg);
  return v;
}

function potMv(a: Args, key: string, required: boolean, def_uV: number): number {
  const v = num(a, key, required, def_uV / 1000, -TECH_E_LIMIT_uV / 1000, TECH_E_LIMIT_uV / 1000, 'range -1000 .. 1000 mV');
  return roundHalfUp(v * 1000);
}

function currentRange(a: Args, p: Plan): void {
  const v = num(a, 'I_max_nA', false, TECH_I_MAX_DEFAULT_nA, 1, TECH_I_MAX_LIMIT_nA, 'range 1 .. 3000000 nA');
  p.I_max_nA = Math.max(1, roundHalfUp(v));
  const r = pickRtia(p.I_max_nA);
  if (!r) fail('I_max_nA', 'too large for the LPTIA');
  p.rtia_ohm = r.ohm;
  p.rtia_code = r.code;
  p.I_fs_nA = Math.floor((TECH_ADC_FS_uV * 1000) / p.rtia_ohm);
}

/** Vertices: CV = E_start, V1, (V2, V1) x (cycles - 1), V2, E_end; else E_start, E_end. */
function vertexList(p: Plan): number[] {
  if (p.kind !== 'cv') return [p.E_start_uV, p.E_end_uV];
  const out = [p.E_start_uV, p.E_v1_uV];
  for (let j = 0; j < 2 * p.cycles - 1; j++) out.push(j % 2 === 0 ? p.E_v2_uV : p.E_v1_uV);
  out.push(p.E_end_uV);
  return out;
}

function segSteps(vs: number[], seg: number, step: number): number {
  return Math.ceil(Math.abs(vs[seg + 1]! - vs[seg]!) / step);
}

function settleWarn(p: Plan, interval_us: number): void {
  p.rf_ohm = pickRf(interval_us);
  const tau_us = Math.floor((p.rtia_ohm * TECH_C20_pF + p.rf_ohm * TECH_C23_pF) / 1e6);
  const settle_us = TECH_SETTLE_TAUS * tau_us;
  if (interval_us < settle_us) {
    p.warn = `settling: ${interval_us} us < ${settle_us} us (5 x (RTIA C20 + RF C23)); a larger I_max_nA gives a smaller RTIA`;
  }
}

function parseOcp(a: Args, p: Plan): void {
  const t_ms = num(a, 't_ms', true, 0, 1, TECH_DURATION_MAX_us / 1000, 'range 1 .. 86400000 ms');
  const dt_ms = num(a, 'dt_ms', true, 0, TECH_T_MIN_us / 1000, TECH_T_STEP_MAX_us / 1000, 'range 2 .. 60000 ms');
  const total = roundHalfUp(t_ms * 1000);
  p.t_sample_us = roundHalfUp(dt_ms * 1000);
  if (p.t_sample_us > total) fail('dt_ms', 'longer than t_ms');
  p.n_points = Math.floor(total / p.t_sample_us);
  p.duration_us = p.n_points * p.t_sample_us;
  p.I_max_nA = TECH_I_MAX_DEFAULT_nA;
  const r = pickRtia(p.I_max_nA)!;
  p.rtia_ohm = r.ohm;
  p.rtia_code = r.code;
  p.I_fs_nA = Math.floor((TECH_ADC_FS_uV * 1000) / p.rtia_ohm);
  p.rf_ohm = pickRf(p.t_sample_us);
}

function numList(v: unknown): number[] | null {
  if (typeof v === 'number') return [v];
  if (!Array.isArray(v) || v.length === 0 || v.length > TECH_CA_MAX_STEPS) return null;
  return v.every((x) => typeof x === 'number') ? (v as number[]) : null;
}

function parseCa(a: Args, p: Plan): void {
  const dt_ms = num(a, 'dt_ms', true, 0, TECH_T_MIN_us / 1000, TECH_T_STEP_MAX_us / 1000, 'range 2 .. 60000 ms');
  p.t_sample_us = roundHalfUp(dt_ms * 1000);
  if (a.E_mV === undefined) fail('E_mV', 'missing');
  if (a.t_ms === undefined) fail('t_ms', 'missing');
  const E = numList(a.E_mV);
  if (!E) fail('E_mV', 'number or 1 .. 8 numbers');
  const t = numList(a.t_ms);
  if (!t) fail('t_ms', 'number or 1 .. 8 numbers');
  if (t.length !== E.length) fail('t_ms', 'needs one time per potential in E_mV');
  let total = 0;
  let points = 0;
  for (let i = 0; i < E.length; i++) {
    if (!(Math.abs(E[i]!) * 1000 <= TECH_E_LIMIT_uV)) fail('E_mV', 'range -1000 .. 1000 mV');
    if (!(t[i]! >= dt_ms && t[i]! <= TECH_DURATION_MAX_us / 1000)) fail('t_ms', 'range dt_ms .. 86400000 ms');
    const step = { E_uV: roundHalfUp(E[i]! * 1000), t_us: roundHalfUp(t[i]! * 1000) };
    p.steps.push(step);
    total += step.t_us;
    points += Math.floor(step.t_us / p.t_sample_us);
  }
  if (total > TECH_DURATION_MAX_us) fail('t_ms', 'total longer than 24 h');
  currentRange(a, p);
  p.n_points = points;
  p.duration_us = total;
  settleWarn(p, p.t_sample_us);
}

function parseSweepCommon(a: Args, p: Plan): void {
  p.E_start_uV = potMv(a, 'E_start_mV', true, 0);
  if (p.kind === 'cv') {
    p.E_v1_uV = potMv(a, 'E_v1_mV', true, 0);
    p.E_v2_uV = potMv(a, 'E_v2_mV', true, 0);
    p.E_end_uV = potMv(a, 'E_end_mV', false, p.E_start_uV);
    const c = num(a, 'cycles', false, 1, 1, TECH_CYCLES_MAX, 'range 1 .. 100');
    if (c !== Math.floor(c)) fail('cycles', 'must be a whole number');
    p.cycles = c;
  } else {
    p.E_end_uV = potMv(a, 'E_end_mV', true, 0);
  }
  const step = num(a, 'E_step_mV', true, 0, TECH_E_STEP_MIN_uV / 1000, TECH_E_STEP_MAX_uV / 1000, 'range 0.538 .. 100 mV');
  p.E_step_uV = roundHalfUp(step * 1000);
  currentRange(a, p);
  const vs = vertexList(p);
  let n = 1;
  for (let s = 0; s + 1 < vs.length; s++) n += segSteps(vs, s, p.E_step_uV);
  if (n < 2) fail(p.kind === 'cv' ? 'E_v1_mV' : 'E_end_mV', 'no potential change');
  if (n > 0xffffffff) fail('E_step_mV', 'too many points');
  p.n_points = n;
}

function checkDuration(p: Plan, period_us: number, param: string): void {
  p.duration_us = p.n_points * period_us;
  if (p.duration_us > TECH_DURATION_MAX_us) fail(param, 'measurement longer than 24 h');
}

function parseCvLsv(a: Args, p: Plan): void {
  parseSweepCommon(a, p);
  const rate = num(a, 'rate_mV_s', true, 0, 0.001, 100000, 'range 0.001 .. 100000 mV/s');
  const t_us = (p.E_step_uV * 1000) / rate;
  if (!(t_us >= TECH_T_MIN_us && t_us <= TECH_T_STEP_MAX_us)) fail('rate_mV_s', 'E_step_mV / rate_mV_s must be 2 ms .. 60 s');
  p.t_step_us = roundHalfUp(t_us);
  checkDuration(p, p.t_step_us, 'rate_mV_s');
  settleWarn(p, p.t_step_us);
}

function checkPulseRange(p: Plan, up: number, down: number, param: string): void {
  const hi = Math.max(p.E_start_uV, p.E_end_uV) + up;
  const lo = Math.min(p.E_start_uV, p.E_end_uV) - down;
  if (hi > TECH_E_LIMIT_uV || lo < -TECH_E_LIMIT_uV) fail(param, 'E with the pulse goes outside -1000 .. 1000 mV');
}

function parseDpv(a: Args, p: Plan): void {
  parseSweepCommon(a, p);
  const pulse = num(a, 'E_pulse_mV', true, 0, -TECH_E_AMP_MAX_uV / 1000, TECH_E_AMP_MAX_uV / 1000, 'range -250 .. 250 mV');
  const tp = num(a, 't_pulse_ms', true, 0, TECH_T_MIN_us / 1000, 1000, 'range 2 .. 1000 ms');
  const tper = num(a, 't_period_ms', true, 0, (2 * TECH_T_MIN_us) / 1000, 10000, 'range 4 .. 10000 ms');
  p.E_amp_uV = roundHalfUp(pulse * 1000);
  if (p.E_amp_uV > -TECH_E_STEP_MIN_uV && p.E_amp_uV < TECH_E_STEP_MIN_uV) fail('E_pulse_mV', '|pulse| must be at least 0.538 mV');
  p.t_pulse_us = roundHalfUp(tp * 1000);
  p.t_step_us = roundHalfUp(tper * 1000);
  if (p.t_step_us < p.t_pulse_us + TECH_T_MIN_us) fail('t_period_ms', 'must be at least t_pulse_ms + 2 ms');
  checkPulseRange(p, Math.max(p.E_amp_uV, 0), Math.max(-p.E_amp_uV, 0), 'E_pulse_mV');
  checkDuration(p, p.t_step_us, 't_period_ms');
  const base = p.t_step_us - p.t_pulse_us;
  settleWarn(p, Math.min(base, p.t_pulse_us));
}

function parseSwv(a: Args, p: Plan): void {
  parseSweepCommon(a, p);
  const amp = num(a, 'E_amp_mV', true, 0, TECH_E_STEP_MIN_uV / 1000, TECH_E_AMP_MAX_uV / 1000, 'range 0.538 .. 250 mV');
  const f = num(a, 'f_Hz', true, 0, 1e6 / (2 * TECH_T_STEP_MAX_us), 1e6 / (2 * TECH_T_MIN_us), 'range 0.0083 .. 250 Hz');
  p.E_amp_uV = roundHalfUp(amp * 1000);
  p.t_step_us = 2 * roundHalfUp(1e6 / (2 * f));
  checkPulseRange(p, p.E_amp_uV, p.E_amp_uV, 'E_amp_mV');
  checkDuration(p, p.t_step_us, 'f_Hz');
  settleWarn(p, p.t_step_us / 2);
}

function parseEis(a: Args, p: Plan): void {
  const fs = num(a, 'f_start_Hz', true, 0, EIS_F_MIN_Hz, EIS_F_MAX_Hz, 'range 0.1 .. 200000 Hz');
  const fe = num(a, 'f_end_Hz', true, 0, EIS_F_MIN_Hz, EIS_F_MAX_Hz, 'range 0.1 .. 200000 Hz');
  const ppd = num(a, 'ppd', false, EIS_PPD_DEFAULT, 1, EIS_PPD_MAX, 'range 1 .. 50');
  if (ppd !== Math.floor(ppd)) fail('ppd', 'must be a whole number');
  p.E_dc_uV = potMv(a, 'E_dc_mV', false, 0);
  const eac = num(a, 'E_ac_mV', false, EIS_E_AC_DEFAULT_uV / 1000, EIS_E_AC_MIN_uV / 1000, EIS_E_AC_MAX_uV / 1000, 'range 1 .. 100 mV rms');
  const teq = num(a, 't_equil_ms', false, 0, 0, EIS_T_EQUIL_MAX_us / 1000, 'range 0 .. 600000 ms');
  const imax = num(a, 'I_max_nA', false, TECH_I_MAX_DEFAULT_nA, 1, TECH_I_MAX_LIMIT_nA, 'range 1 .. 3000000 nA');
  p.we = 'se0';
  if (a.we !== undefined) {
    if (a.we === 'se0' || a.we === 'de0') p.we = a.we;
    else fail('we', 'must be "se0" or "de0"');
  }
  p.f_start_Hz = f32(fs);
  p.f_end_Hz = f32(fe);
  p.ppd = ppd;
  p.t_equil_us = roundHalfUp(teq * 1000);
  const amp = eisAmpUv(roundHalfUp(eac * 1000));
  if (amp === null) fail('E_ac_mV', 'outside the HSDAC range');
  p.E_ac_uV = amp;
  if (Math.abs(p.E_dc_uV) + Math.SQRT2 * p.E_ac_uV > TECH_E_LIMIT_uV) fail('E_ac_mV', '|E_dc_mV| + 1.414 x E_ac_mV must stay within 1000 mV');
  p.n_points = eisNPoints(p.f_start_Hz, p.f_end_Hz, p.ppd);
  if (p.n_points > EIS_MAX_POINTS) fail('ppd', 'too many points (at most 128)');
  p.I_max_nA = Math.max(1, roundHalfUp(imax));
  // The RCAL sweep runs on the same RTIA: it must hold the RCAL current too (D-075).
  const I_rcal = eisRcalPeakNa(p.E_ac_uV);
  const rtia = eisPickRtia(Math.max(p.I_max_nA, I_rcal), p.we === 'de0');
  if (rtia === null) fail('I_max_nA', 'too large for DE0 (smallest RTIA 1.1 kOhm): at most 654545 nA');
  p.rtia_ohm = rtia;
  p.I_fs_nA = Math.floor((TECH_ADC_FS_uV * 1000) / rtia);
  const V_rcal_uV = Math.floor((I_rcal * rtia) / 1000);
  if (V_rcal_uV < EIS_RCAL_WARN_uV) {
    p.warn = `RCAL signal ${V_rcal_uV} uV peak < ${EIS_RCAL_WARN_uV} uV (0.5 % of ADC range): noisier Z; lower I_max_nA or raise E_ac_mV`;
  }
  let d = EIS_LPDAC_SETTLE_us + eisCellWaitUs(p.E_dc_uV, p.t_equil_us);
  for (let k = 0; k < p.n_points; k++) d += 2 * eisDftTimeUs(eisFreqHz(p.f_start_Hz, p.f_end_Hz, p.n_points, k));
  p.duration_us = d;
}

/** Check the parameters of a technique like the firmware; throws ParamError. */
export function parseTech(kind: DemoTech, args: Args): Plan {
  const p: Plan = {
    kind,
    n_points: 0,
    duration_us: 0,
    warn: null,
    I_max_nA: 0,
    rtia_ohm: 0,
    rtia_code: 0,
    rf_ohm: 0,
    I_fs_nA: 0,
    t_sample_us: 0,
    steps: [],
    E_start_uV: 0,
    E_v1_uV: 0,
    E_v2_uV: 0,
    E_end_uV: 0,
    E_step_uV: 0,
    cycles: 1,
    t_step_us: 0,
    t_pulse_us: 0,
    E_amp_uV: 0,
    f_start_Hz: 0,
    f_end_Hz: 0,
    ppd: 0,
    E_dc_uV: 0,
    E_ac_uV: 0,
    t_equil_us: 0,
    we: 'se0',
  };
  switch (kind) {
    case 'ocp':
      parseOcp(args, p);
      break;
    case 'ca':
      parseCa(args, p);
      break;
    case 'cv':
    case 'lsv':
      parseCvLsv(args, p);
      break;
    case 'dpv':
      parseDpv(args, p);
      break;
    case 'swv':
      parseSwv(args, p);
      break;
    case 'eis':
      parseEis(args, p);
      break;
  }
  return p;
}

/* ---- timeline (tech_next) ---------------------------------------------------- */

/** Set the potential, or take a sample (part 1 = first sample of a DPV/SWV pair, 2 = second). */
export type TechEvent = { kind: 'set'; t_us: number; E_uV: number } | { kind: 'sample'; t_us: number; E_uV: number; point: number; part: 0 | 1 | 2 };

function* staircase(p: Plan): Generator<number> {
  const vs = vertexList(p);
  yield vs[0]!;
  for (let seg = 0; seg + 1 < vs.length; seg++) {
    const a = vs[seg]!;
    const b = vs[seg + 1]!;
    const n = segSteps(vs, seg, p.E_step_uV);
    for (let k = 1; k <= n; k++) yield k === n ? b : b > a ? a + k * p.E_step_uV : a - k * p.E_step_uV;
  }
}

/** Events of a technique in time order (not EIS: the runner sweeps frequencies). */
export function* techEvents(p: Plan): Generator<TechEvent> {
  if (p.kind === 'eis') return;
  if (p.kind === 'ocp') {
    for (let k = 0; k < p.n_points; k++) yield { kind: 'sample', t_us: (k + 1) * p.t_sample_us, E_uV: 0, point: k, part: 0 };
    return;
  }
  if (p.kind === 'ca') {
    let t0 = 0;
    let point = 0;
    for (const s of p.steps) {
      yield { kind: 'set', t_us: t0, E_uV: s.E_uV };
      const n = Math.floor(s.t_us / p.t_sample_us);
      for (let k = 1; k <= n; k++) yield { kind: 'sample', t_us: t0 + k * p.t_sample_us, E_uV: s.E_uV, point: point++, part: 0 };
      t0 += s.t_us;
    }
    return;
  }
  let point = 0;
  const dpv = p.kind === 'dpv';
  const dir = p.E_end_uV >= p.E_start_uV ? 1 : -1;
  const first = dpv ? p.t_step_us - p.t_pulse_us : p.t_step_us / 2;
  for (const E of staircase(p)) {
    const t0 = point * p.t_step_us;
    if (p.kind === 'cv' || p.kind === 'lsv') {
      yield { kind: 'set', t_us: t0, E_uV: E };
      yield { kind: 'sample', t_us: t0 + p.t_step_us, E_uV: E, point: point++, part: 0 };
      continue;
    }
    // DPV: base, sample, pulse, sample. SWV: forward half, sample, reverse half, sample.
    yield { kind: 'set', t_us: t0, E_uV: dpv ? E : E + dir * p.E_amp_uV };
    yield { kind: 'sample', t_us: t0 + first, E_uV: E, point, part: 1 };
    yield { kind: 'set', t_us: t0 + first, E_uV: dpv ? E + p.E_amp_uV : E - dir * p.E_amp_uV };
    yield { kind: 'sample', t_us: t0 + p.t_step_us, E_uV: E, point: point++, part: 2 };
  }
}
