/**
 * Technique parameters as the firmware accepts them (ad5940_firmware
 * docs/PROTOCOL.md "Techniki pomiarowe" and "EIS", src/tech/tech.c, tech.h,
 * eis.h; DECISIONS D-039, D-049, D-050). Limits here must match the firmware;
 * the firmware stays the final authority and its err is shown as well.
 */
import type { Technique } from '../proto/protocol';

/** |E| ≤ 1000 mV (tech.h TECH_E_LIMIT_uV; D-039). */
export const E_LIMIT_mV = 1000;
/** Smallest potential step: one LPDAC LSB 0.5372 mV, rounded up (tech.h TECH_E_STEP_MIN_uV). */
export const E_STEP_MIN_mV = 0.538;
/** tech.h TECH_E_STEP_MAX_uV. */
export const E_STEP_MAX_mV = 100;
/** DPV pulse / SWV amplitude limit (tech.h TECH_E_AMP_MAX_uV). */
export const E_AMP_MAX_mV = 250;
/** Shortest and longest time segment (tech.h TECH_T_MIN_us, TECH_T_STEP_MAX_us). */
export const T_MIN_ms = 2;
export const T_STEP_MAX_ms = 60_000;
/** Longest measurement: 24 h (tech.h TECH_DURATION_MAX_us). */
export const DURATION_MAX_ms = 24 * 3600 * 1000;
/** CA steps (tech.h TECH_CA_MAX_STEPS) and CV cycles (TECH_CYCLES_MAX). */
export const CA_MAX_STEPS = 8;
export const CYCLES_MAX = 100;
/** I_max_nA range and default (tech.h TECH_I_MAX_LIMIT_nA, TECH_I_MAX_DEFAULT_nA). */
export const I_MAX_LIMIT_nA = 3_000_000;
export const I_MAX_DEFAULT_nA = 100_000;
/** CV/LSV scan rate (tech.c parse_cv_lsv). */
export const RATE_MIN_mV_s = 0.001;
export const RATE_MAX_mV_s = 100_000;
/** DPV times (tech.c parse_dpv). */
export const T_PULSE_MAX_ms = 1000;
export const T_PERIOD_MIN_ms = 4;
export const T_PERIOD_MAX_ms = 10_000;
/** SWV frequency: half period 2 ms … 60 s (tech.c parse_swv). */
export const SWV_F_MIN_Hz = 1e6 / (2 * T_STEP_MAX_ms * 1000);
export const SWV_F_MAX_Hz = 1e6 / (2 * T_MIN_ms * 1000);
/** EIS (eis.h, D-049, D-050). */
export const EIS_F_MIN_Hz = 0.1;
export const EIS_F_MAX_Hz = 200_000;
export const EIS_PPD_MAX = 50;
export const EIS_PPD_DEFAULT = 10;
export const EIS_MAX_POINTS = 128;
export const EIS_E_AC_MIN_mV = 1;
export const EIS_E_AC_MAX_mV = 100;
export const EIS_E_AC_DEFAULT_mV = 10;
export const EIS_T_EQUIL_MAX_ms = 600_000;
/** With we = de0 the smallest RTIA is 1.1 kΩ (PROTOCOL.md, EIS: I_max_nA up to 654 545). */
export const EIS_DE0_I_MAX_nA = 654_545;

export type FieldKind = 'number' | 'int' | 'list' | 'enum';

export interface FieldDef {
  /** Protocol parameter name. */
  key: string;
  kind: FieldKind;
  unit: string;
  required: boolean;
  /** Value put in the form for a new measurement ('' = empty, firmware default). */
  initial: string;
  /** Default the firmware uses when the field is empty (shown as placeholder). */
  fwDefault?: string;
  min?: number;
  max?: number;
  options?: string[];
  /** Shown under "more parameters". */
  advanced?: boolean;
}

export type PlotKind = 'IE' | 'It' | 'Et' | 'EIS';

export interface TechDef {
  id: Technique;
  fields: FieldDef[];
  plot: PlotKind;
}

const I_MAX: FieldDef = { key: 'I_max_nA', kind: 'number', unit: 'nA', required: false, initial: '', fwDefault: String(I_MAX_DEFAULT_nA), min: 1, max: I_MAX_LIMIT_nA, advanced: true };
const E = (key: string, initial: string, required = true, fwDefault?: string): FieldDef => ({ key, kind: 'number', unit: 'mV', required, initial, min: -E_LIMIT_mV, max: E_LIMIT_mV, ...(fwDefault !== undefined ? { fwDefault } : {}) });
const STEP: FieldDef = { key: 'E_step_mV', kind: 'number', unit: 'mV', required: true, initial: '10', min: E_STEP_MIN_mV, max: E_STEP_MAX_mV };
const RATE: FieldDef = { key: 'rate_mV_s', kind: 'number', unit: 'mV/s', required: true, initial: '100', min: RATE_MIN_mV_s, max: RATE_MAX_mV_s };

/** Initial values suit the dummy cell (10 kΩ, ad5940_firmware HARDWARE.md section 5). */
export const TECHS: Record<Technique, TechDef> = {
  cv: {
    id: 'cv',
    plot: 'IE',
    fields: [
      E('E_start_mV', '0'),
      E('E_v1_mV', '500'),
      E('E_v2_mV', '-500'),
      { ...E('E_end_mV', '', false), fwDefault: 'E_start_mV' },
      STEP,
      RATE,
      { key: 'cycles', kind: 'int', unit: '', required: false, initial: '1', fwDefault: '1', min: 1, max: CYCLES_MAX },
      I_MAX,
    ],
  },
  lsv: { id: 'lsv', plot: 'IE', fields: [E('E_start_mV', '-500'), E('E_end_mV', '500'), STEP, RATE, I_MAX] },
  ca: {
    id: 'ca',
    plot: 'It',
    fields: [
      { key: 'E_mV', kind: 'list', unit: 'mV', required: true, initial: '200', min: -E_LIMIT_mV, max: E_LIMIT_mV },
      { key: 't_ms', kind: 'list', unit: 'ms', required: true, initial: '5000', min: T_MIN_ms, max: DURATION_MAX_ms },
      { key: 'dt_ms', kind: 'number', unit: 'ms', required: true, initial: '100', min: T_MIN_ms, max: T_STEP_MAX_ms },
      I_MAX,
    ],
  },
  dpv: {
    id: 'dpv',
    plot: 'IE',
    fields: [
      E('E_start_mV', '-200'),
      E('E_end_mV', '400'),
      { ...STEP, initial: '5' },
      { key: 'E_pulse_mV', kind: 'number', unit: 'mV', required: true, initial: '50', min: -E_AMP_MAX_mV, max: E_AMP_MAX_mV },
      { key: 't_pulse_ms', kind: 'number', unit: 'ms', required: true, initial: '50', min: T_MIN_ms, max: T_PULSE_MAX_ms },
      { key: 't_period_ms', kind: 'number', unit: 'ms', required: true, initial: '200', min: T_PERIOD_MIN_ms, max: T_PERIOD_MAX_ms },
      I_MAX,
    ],
  },
  swv: {
    id: 'swv',
    plot: 'IE',
    fields: [
      E('E_start_mV', '-200'),
      E('E_end_mV', '400'),
      { ...STEP, initial: '5' },
      { key: 'E_amp_mV', kind: 'number', unit: 'mV', required: true, initial: '25', min: E_STEP_MIN_mV, max: E_AMP_MAX_mV },
      { key: 'f_Hz', kind: 'number', unit: 'Hz', required: true, initial: '25', min: SWV_F_MIN_Hz, max: SWV_F_MAX_Hz },
      I_MAX,
    ],
  },
  ocp: {
    id: 'ocp',
    plot: 'Et',
    fields: [
      { key: 't_ms', kind: 'number', unit: 'ms', required: true, initial: '10000', min: 1, max: DURATION_MAX_ms },
      { key: 'dt_ms', kind: 'number', unit: 'ms', required: true, initial: '100', min: T_MIN_ms, max: T_STEP_MAX_ms },
    ],
  },
  eis: {
    id: 'eis',
    plot: 'EIS',
    fields: [
      { key: 'f_start_Hz', kind: 'number', unit: 'Hz', required: true, initial: '100000', min: EIS_F_MIN_Hz, max: EIS_F_MAX_Hz },
      { key: 'f_end_Hz', kind: 'number', unit: 'Hz', required: true, initial: '1', min: EIS_F_MIN_Hz, max: EIS_F_MAX_Hz },
      { key: 'ppd', kind: 'int', unit: '', required: false, initial: '10', fwDefault: String(EIS_PPD_DEFAULT), min: 1, max: EIS_PPD_MAX },
      { ...E('E_dc_mV', '0', false), fwDefault: '0' },
      { key: 'E_ac_mV', kind: 'number', unit: 'mV rms', required: false, initial: '10', fwDefault: String(EIS_E_AC_DEFAULT_mV), min: EIS_E_AC_MIN_mV, max: EIS_E_AC_MAX_mV },
      { key: 'we', kind: 'enum', unit: '', required: false, initial: 'se0', fwDefault: 'se0', options: ['se0', 'de0'], advanced: true },
      { key: 't_equil_ms', kind: 'number', unit: 'ms', required: false, initial: '', fwDefault: '0', min: 0, max: EIS_T_EQUIL_MAX_ms, advanced: true },
      I_MAX,
    ],
  },
};

export const TECH_ORDER: Technique[] = ['cv', 'lsv', 'dpv', 'swv', 'ca', 'ocp', 'eis'];

export function initialValues(tech: Technique): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of TECHS[tech].fields) out[f.key] = f.initial;
  return out;
}
