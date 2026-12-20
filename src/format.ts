/** Number formatting for the UI. */

/** Duration: "850 ms", "12.3 s", "2 min 05 s", "1 h 02 min". */
export function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '?';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s < 10 ? s.toFixed(2) : s.toFixed(1)} s`;
  const totalS = Math.round(s);
  if (totalS < 3600) return `${Math.floor(totalS / 60)} min ${String(totalS % 60).padStart(2, '0')} s`;
  const totalMin = Math.round(totalS / 60);
  return `${Math.floor(totalMin / 60)} h ${String(totalMin % 60).padStart(2, '0')} min`;
}

/** Significant digits without trailing zeros: 3 → "150", "1.5", "0.0123". */
export function fmtSig(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return String(v);
  if (v === 0) return '0';
  const s = Number(v.toPrecision(digits));
  return Math.abs(s) >= 1e6 ? s.toExponential(digits - 1) : String(s);
}

/** Current given in nA with the fitting unit: "150 µA", "1.76 µA", "820 nA". */
export function fmtCurrent(nA: number): string {
  const a = Math.abs(nA);
  if (a >= 1e6) return `${fmtSig(nA / 1e6)} mA`;
  if (a >= 1e3) return `${fmtSig(nA / 1e3)} µA`;
  return `${fmtSig(nA)} nA`;
}

/** Resistance: "512 kΩ", "6 kΩ", "200 Ω". */
export function fmtOhm(ohm: number, digits = 3): string {
  const a = Math.abs(ohm);
  if (a >= 1e6) return `${fmtSig(ohm / 1e6, digits)} MΩ`;
  if (a >= 1e3) return `${fmtSig(ohm / 1e3, digits)} kΩ`;
  return `${fmtSig(ohm, digits)} Ω`;
}
