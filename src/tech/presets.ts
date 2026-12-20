/**
 * Ready parameter sets for the simple interface (ROADMAP A8, DECISIONS
 * A-034), and the user's own sets kept in localStorage. A preset fills the
 * whole form of its technique; in the demo (and on SIM firmware) it also
 * picks the dummy cell model it was made for.
 */
import type { TextKey } from '../i18n';
import type { Technique } from '../proto/protocol';
import { initialValues, TECHS } from './defs';

export interface Preset {
  id: string;
  tech: Technique;
  /** Form values (strings as typed); fields left out take their initial value. */
  values: Record<string, string>;
  /** EIS only: measure the OCP first and use it as E dc (run.ts runEisAtOcp). */
  atOcp?: boolean;
  /** SIM / demo dummy cell (sim_cell) the preset is for. */
  simCell?: 'r10k' | 'randles';
  /** Built-in presets: i18n keys of the name and of the hint. */
  nameKey?: TextKey;
  hintKey?: TextKey;
  /** Own presets: the name the user gave. */
  label?: string;
}

/**
 * Built-in presets. The two tests are for the dummy cell of the board
 * (ad5940_firmware docs/HARDWARE.md section 5: R1 10 kΩ 0.1 % with JP1 on
 * "CV"; the Randles network with JP1 on "EIS"). The ferri/ferro window
 * −200 … +600 mV vs Ag/AgCl covers the Fe(CN)6 3−/4− couple
 * (E°' ≈ +0.2 V vs Ag/AgCl; e.g. LibreTexts "Cyclic Voltammetry at Solid
 * Electrodes", 0.1 M KCl). Its peak current at 50 mV/s on a 3 mm disc is
 * about 0.1 mA (Randles–Ševčík), hence the ±1 mA range.
 */
export const PRESETS: readonly Preset[] = [
  {
    id: 'test-r10k',
    tech: 'cv',
    values: { E_start_mV: '0', E_v1_mV: '500', E_v2_mV: '-500', E_end_mV: '', E_step_mV: '10', rate_mV_s: '100', cycles: '1', I_max_nA: '100000' },
    simCell: 'r10k',
    nameKey: 'preset.testR10k',
    hintKey: 'preset.testR10k.hint',
  },
  {
    id: 'test-randles',
    tech: 'eis',
    values: { f_start_Hz: '100000', f_end_Hz: '1', ppd: '10', E_dc_mV: '0', E_ac_mV: '10', we: 'se0', t_equil_ms: '', I_max_nA: '' },
    atOcp: false,
    simCell: 'randles',
    nameKey: 'preset.testRandles',
    hintKey: 'preset.testRandles.hint',
  },
  {
    id: 'ferri-cv',
    tech: 'cv',
    values: { E_start_mV: '0', E_v1_mV: '600', E_v2_mV: '-200', E_end_mV: '', E_step_mV: '5', rate_mV_s: '50', cycles: '1', I_max_nA: '1000000' },
    nameKey: 'preset.ferri',
    hintKey: 'preset.ferri.hint',
  },
  {
    id: 'eis-ocp',
    tech: 'eis',
    values: { f_start_Hz: '100000', f_end_Hz: '1', ppd: '10', E_dc_mV: '0', E_ac_mV: '10', we: 'se0', t_equil_ms: '', I_max_nA: '' },
    atOcp: true,
    nameKey: 'preset.eis',
    hintKey: 'preset.eis.hint',
  },
  {
    id: 'ocp-60',
    tech: 'ocp',
    values: { t_ms: '60000', dt_ms: '100' },
    nameKey: 'preset.ocp60',
    hintKey: 'preset.ocp60.hint',
  },
];

/** The whole form of a preset: its values over the initial values of the technique. */
export function presetValues(p: Preset): Record<string, string> {
  const out = initialValues(p.tech);
  for (const k of Object.keys(out)) if (typeof p.values[k] === 'string') out[k] = p.values[k];
  return out;
}

const KEY_OWN = 'ad5940app.presets';
/** Own presets: at most this many are kept. */
export const OWN_MAX = 30;

function isPreset(x: unknown): x is Preset {
  if (!x || typeof x !== 'object') return false;
  const p = x as Preset;
  return typeof p.id === 'string' && typeof p.tech === 'string' && p.tech in TECHS && typeof p.values === 'object' && p.values !== null && typeof p.label === 'string';
}

export function ownPresets(): Preset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY_OWN) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter(isPreset) : [];
  } catch {
    return [];
  }
}

function storeOwn(list: Preset[]): void {
  try {
    localStorage.setItem(KEY_OWN, JSON.stringify(list.slice(-OWN_MAX)));
  } catch {
    /* storage full or disabled */
  }
}

/** Save the present form as an own preset; one with the same name and technique is replaced. */
export function saveOwnPreset(label: string, tech: Technique, values: Record<string, string>, atOcp?: boolean): Preset {
  const name = label.trim().slice(0, 60);
  const kept = ownPresets().filter((x) => !(x.label === name && x.tech === tech));
  // Ids must stay unique even when two presets are saved within the same millisecond.
  const taken = new Set(ownPresets().map((x) => x.id));
  const base = `own-${Date.now().toString(36)}`;
  let id = base;
  for (let n = 1; taken.has(id); n++) id = `${base}-${n}`;
  const p: Preset = { id, tech, values: { ...values }, label: name, ...(atOcp !== undefined ? { atOcp } : {}) };
  storeOwn([...kept, p]);
  return p;
}

export function removeOwnPreset(id: string): void {
  storeOwn(ownPresets().filter((x) => x.id !== id));
}

export function findPreset(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id) ?? ownPresets().find((p) => p.id === id);
}
