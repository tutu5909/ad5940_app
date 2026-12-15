/**
 * Dummy cell model and noise of the demo device: a port of the SIM firmware
 * (ad5940_firmware src/sim/sim_cell.c, src/afe/lpdac.c), so the demo answers
 * like the firmware built with POT_SIM=1. The C code computes in float; this
 * port rounds to float (Math.fround) where it changes visible digits.
 */

const f32 = Math.fround;

/* ---- LPDAC grid (src/afe/lpdac.h, lpdac.c) ---------------------------------- */

export const LPDAC_V0_uV = 200_000;
export const LPDAC_LSB12_uV = 2_200_000 / 4095;
export const LPDAC_CODE12_MAX = 4095;
export const LPDAC_VBIAS_MIN_uV = 300_000;
export const LPDAC_VZERO_CODE6 = 33;

/** Potential the LPDAC really applies for E_uV (lpdac_quantize_uV); E_uV itself if no code fits. */
export function lpdacQuantize(E_uV: number): number {
  const code6 = LPDAC_VZERO_CODE6;
  const target = 64 * code6 - E_uV / LPDAC_LSB12_uV;
  const rounded = Math.floor(target + 0.5);
  if (rounded < 0 || rounded > LPDAC_CODE12_MAX) return E_uV;
  let c12 = rounded;
  if (rounded < 64 * code6) {
    if (c12 === 0) return E_uV;
    c12--; // DS Rev. C p. 31 (lpdac.c)
  }
  if (LPDAC_V0_uV + c12 * LPDAC_LSB12_uV < LPDAC_VBIAS_MIN_uV) return E_uV;
  return Math.floor((64 * code6 - rounded) * LPDAC_LSB12_uV + 0.5);
}

/* ---- noise (sim_cell.c) ------------------------------------------------------ */

/** xorshift32 and an approximately normal deviate (sum of 4 uniforms). */
export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 0x2545f491; // the state must not be 0
  }
  u32(): number {
    let x = this.s;
    x = (x ^ (x << 13)) >>> 0;
    x = (x ^ (x >>> 17)) >>> 0;
    x = (x ^ (x << 5)) >>> 0;
    this.s = x;
    return x;
  }
  gauss(): number {
    let sum = 0;
    for (let i = 0; i < 4; i++) sum = f32(sum + f32((this.u32() >>> 8) * (1 / 16777216)));
    return f32(f32(sum - 2) * f32(1.7320508));
  }
}

/** engine_sim.c SIM_RNG_SEED. */
export const SIM_RNG_SEED = 0x5eed1234;

/* ---- dummy cell (sim_cell.h: docs/HARDWARE.md section 5) --------------------- */

export type CellMode = 'r10k' | 'randles';
export const CELL_MODES: readonly CellMode[] = ['r10k', 'randles'];

export const SIM_R1_ohm = 10_000;
export const SIM_R2_ohm = 100;
export const SIM_R3_ohm = 10_000;
export const SIM_C1_F = 100e-9;

/** Steady-state current in nA for E_mV (sim_cell_dc_nA). */
export function cellDcNa(mode: CellMode, E_mV: number): number {
  const r = mode === 'randles' ? SIM_R2_ohm + SIM_R3_ohm : SIM_R1_ohm;
  return (E_mV / r) * 1e6;
}

/** Small-signal impedance at f_Hz (sim_cell_impedance): [re, im] in ohm. */
export function cellImpedance(mode: CellMode, f_Hz: number): [number, number] {
  if (mode !== 'randles') return [SIM_R1_ohm, 0];
  const wrc = 2 * Math.PI * f_Hz * SIM_R3_ohm * SIM_C1_F;
  const den = 1 + wrc * wrc;
  return [SIM_R2_ohm + SIM_R3_ohm / den, (-SIM_R3_ohm * wrc) / den];
}

/** The cell with its state (C1 voltage of the Randles cell). */
export class Cell {
  private vc_mV = 0;
  constructor(readonly mode: CellMode) {}

  /** Hold E_mV for dt_us and return the current at the end, in nA (sim_cell_step). */
  step(E_mV: number, dt_us: number): number {
    if (this.mode !== 'randles') return cellDcNa('r10k', E_mV);
    // R2 in series with (R3 || C1): vc relaxes towards E R3 / (R2 + R3), tau = C1 (R2 || R3).
    const rPar = (SIM_R2_ohm * SIM_R3_ohm) / (SIM_R2_ohm + SIM_R3_ohm);
    const tau_s = SIM_C1_F * rPar;
    const vInf = (E_mV * SIM_R3_ohm) / (SIM_R2_ohm + SIM_R3_ohm);
    this.vc_mV = vInf + (this.vc_mV - vInf) * Math.exp(-(dt_us * 1e-6) / tau_s);
    return ((E_mV - this.vc_mV) / SIM_R2_ohm) * 1e6;
  }
}
