/** Impedance spectrum taken from a measurement for the analysis. */

export interface Spectrum {
  /** Hz, falling. */
  f: number[];
  /** Z' and Z" in ohm (Z" negative for a capacitive cell, as the device sends it). */
  re: number[];
  im: number[];
  /** Points left out because a value is missing or the input was out of range (ovl). */
  dropped: number;
}

/** Fewest points for a fit or a check to mean anything. */
export const MIN_POINTS = 6;

export interface FreqRange {
  min_Hz: number | null;
  max_Hz: number | null;
}

/** Usable points of an EIS measurement (columns of Measurement), highest frequency first; "range" keeps only part of them. */
export function spectrumOf(cols: Record<string, number[]>, range?: FreqRange): Spectrum {
  const f = cols.f_Hz ?? [];
  const re = cols.Zre_ohm ?? [];
  const im = cols.Zim_ohm ?? [];
  const lo = range?.min_Hz ?? 0;
  const hi = range?.max_Hz ?? Infinity;
  const idx: number[] = [];
  let dropped = 0;
  for (let i = 0; i < f.length; i++) {
    if (f[i]! < lo || f[i]! > hi) continue;
    const ok = f[i]! > 0 && Number.isFinite(re[i]) && Number.isFinite(im[i]) && Math.hypot(re[i]!, im[i]!) > 0 && cols.ovl?.[i] !== 1;
    if (ok) idx.push(i);
    else dropped++;
  }
  idx.sort((a, b) => f[b]! - f[a]!);
  return { f: idx.map((i) => f[i]!), re: idx.map((i) => re[i]!), im: idx.map((i) => im[i]!), dropped };
}
