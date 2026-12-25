// Simulated CV and DPV measurements with peaks, as files for the page: the
// demo cells are resistors and capacitors and have none. The CV is that of
// tools/peaks-reference.py (reversible couple, E° = 230 mV); the DPV curves
// are the reversible peak at 180 mV, 45 nA per µM, with noise. The name and
// the note of each file say that it is simulated.
import { readFileSync } from 'node:fs';

/** Repeatable noise, σ = 1. */
function noise(seed) {
  let a = seed >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

const file = (tech, name, fields, rows) => ({
  name: `${name.replace(/[^\w.-]+/g, '_')}.csv`,
  mimeType: 'text/csv',
  buffer: Buffer.from([`# command: ${tech}`, '# params: {}', `# name: ${name}`, '# note: simulated', '# started: 2026-12-25T10:00:00.000Z', '# result: ok', fields.join(','), ...rows.map((r) => r.join(','))].join('\n') + '\n'),
});

export function sampleCv(name = 'CV (sim)') {
  const { cv_reversible: c } = JSON.parse(readFileSync(new URL('../tests/fixtures/peaks/reference.json', import.meta.url), 'utf8'));
  return file('cv', name, ['n', 't_us', 'E_mV', 'I_nA', 'ovl'], c.E.map((E, i) => [i, Math.round(c.t_s[i] * 1e6), E, c.I[i], 0]));
}

/** conc_uM: concentration; the name shows it, or `name` when given. */
export function sampleDpv(conc_uM, name = `DPV ${conc_uM} µM (sim)`, seed = Math.round(conc_uM * 10) + 7) {
  const g = noise(seed);
  const f = 96485.33212 / (8.314462618 * 298.15) / 1000;
  // Reversible couple, pulse 50 mV: Parry, Osteryoung, Anal. Chem. 37 (1965) 1634.
  const s = Math.exp((f * 50) / 2);
  const shape = (E) => ((P) => P / ((s + P) * (1 + P * s)))(Math.exp(f * (E - 180)));
  // Standards are never exact: 2 % and 6 nA of scatter from one measurement to the next.
  const top = 45 * conc_uM * (1 + 0.02 * g()) + 6 * g();
  const rows = [];
  for (let i = 0, E = -150; E <= 500; i++, E += 5) {
    const I2 = 400 + 0.5 * E + (top * 1.15 * shape(E)) / shape(180) + 3 * g();
    const I1 = 380 + 0.3 * E + (top * 0.15 * shape(E)) / shape(180) + 3 * g();
    rows.push([i, i * 100000, E, (I2 - I1).toFixed(3), I1.toFixed(3), I2.toFixed(3), 0]);
  }
  return file('dpv', name, ['n', 't_us', 'E_mV', 'I_nA', 'I1_nA', 'I2_nA', 'ovl'], rows);
}
