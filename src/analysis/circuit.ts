/**
 * Equivalent circuits: the text form, the impedance and the ready circuits.
 *
 * The text form is that of impedance.py (Murbach et al., J. Open Source
 * Softw. 5 (2020) 2349): "-" joins in series, "p(a,b)" in parallel, an element
 * is a type and a number: R0-p(R1-W1,C1). So a circuit can be copied between
 * the two. Element formulas: Orazem, Tribollet, Electrochemical Impedance
 * Spectroscopy, 2nd ed., Wiley 2017; the same as impedance.py elements.py,
 * which tests/fixtures/eis were computed with.
 */

export type ElementType = 'R' | 'C' | 'L' | 'CPE' | 'W' | 'Wo' | 'Ws';
/** What a parameter is: its scale, limits and start values follow from it. */
export type ParamKind = 'R' | 'C' | 'L' | 'Q' | 'alpha' | 'sigma' | 'tau';

export const UNITS: Record<ParamKind, string> = { R: 'Ω', C: 'F', L: 'H', Q: 'S·s^α', alpha: '', sigma: 'Ω·s^-½', tau: 's' };

const ELEMENTS: Record<ElementType, { suffix: string; kind: ParamKind }[]> = {
  R: [{ suffix: '', kind: 'R' }],
  C: [{ suffix: '', kind: 'C' }],
  L: [{ suffix: '', kind: 'L' }],
  CPE: [{ suffix: '.Q', kind: 'Q' }, { suffix: '.α', kind: 'alpha' }],
  W: [{ suffix: '', kind: 'sigma' }],
  Wo: [{ suffix: '.R', kind: 'R' }, { suffix: '.τ', kind: 'tau' }],
  Ws: [{ suffix: '.R', kind: 'R' }, { suffix: '.τ', kind: 'tau' }],
};

export interface ParamDef {
  name: string;
  kind: ParamKind;
}

type Node = { t: 'el'; el: ElementType; i: number } | { t: 's' | 'p'; c: Node[] };

export interface Circuit {
  code: string;
  params: ParamDef[];
  root: Node;
}

export const MAX_PARAMS = 12;
const MAX_CODE = 200;

export type CircuitErrorKey = 'empty' | 'tooLong' | 'element' | 'syntax' | 'parallel' | 'twice' | 'tooMany';

export class CircuitError extends Error {
  constructor(
    readonly key: CircuitErrorKey,
    readonly at = '',
  ) {
    super(`${key} ${at}`);
  }
}

/** Read a circuit in the impedance.py notation. Throws CircuitError. */
export function parseCircuit(text: string): Circuit {
  const code = text.replace(/\s+/g, '');
  if (!code) throw new CircuitError('empty');
  if (code.length > MAX_CODE) throw new CircuitError('tooLong');
  const params: ParamDef[] = [];
  const names = new Set<string>();
  let pos = 0;
  const rest = (): string => code.slice(pos, pos + 12) || '…';

  const element = (): Node => {
    const m = /^([A-Za-z]+)(\d*)/.exec(code.slice(pos));
    if (!m) throw new CircuitError('syntax', rest());
    const el = m[1]! as ElementType;
    if (!Object.hasOwn(ELEMENTS, el)) throw new CircuitError('element', m[0]);
    if (names.has(m[0])) throw new CircuitError('twice', m[0]);
    names.add(m[0]);
    pos += m[0].length;
    const i = params.length;
    for (const p of ELEMENTS[el]) params.push({ name: m[0] + p.suffix, kind: p.kind });
    if (params.length > MAX_PARAMS) throw new CircuitError('tooMany', String(MAX_PARAMS));
    return { t: 'el', el, i };
  };
  const series = (): Node => {
    const c: Node[] = [part()];
    while (code[pos] === '-') {
      pos++;
      c.push(part());
    }
    return c.length === 1 ? c[0]! : { t: 's', c };
  };
  const part = (): Node => {
    if (!code.startsWith('p(', pos)) return element();
    const from = rest();
    pos += 2;
    const c: Node[] = [series()];
    while (code[pos] === ',') {
      pos++;
      c.push(series());
    }
    if (code[pos] !== ')') throw new CircuitError('syntax', rest());
    pos++;
    if (c.length < 2) throw new CircuitError('parallel', from);
    return { t: 'p', c };
  };

  const root = series();
  if (pos !== code.length) throw new CircuitError('syntax', rest());
  return { code, params, root };
}

type Cx = [number, number];

/** tanh of √(jωτ) over √(jωτ), or its coth; for large arguments tanh → 1. */
function warburgFinite(R: number, wt: number, open: boolean): Cx {
  // x = √(jωτ) = a + ja, a = √(ωτ/2)
  const a = Math.sqrt(wt / 2);
  let tr = 1;
  let ti = 0;
  if (a < 20) {
    // tanh(a + jb) = (sinh 2a + j sin 2b) / (cosh 2a + cos 2b)
    const d = Math.cosh(2 * a) + Math.cos(2 * a);
    tr = Math.sinh(2 * a) / d;
    ti = Math.sin(2 * a) / d;
  }
  let [nr, ni] = [tr, ti];
  if (open) {
    const m = tr * tr + ti * ti;
    [nr, ni] = [tr / m, -ti / m];
  }
  // (nr + j ni) / (a + ja)
  const d = 2 * a * a;
  return [(R * (nr * a + ni * a)) / d, (R * (ni * a - nr * a)) / d];
}

function elementZ(el: ElementType, w: number, p: ArrayLike<number>, i: number): Cx {
  switch (el) {
    case 'R':
      return [p[i]!, 0];
    case 'C': // 1 / (jωC)
      return [0, -1 / (w * p[i]!)];
    case 'L': // jωL
      return [0, w * p[i]!];
    case 'CPE': {
      // 1 / (Q (jω)^α): Orazem, Tribollet, chapter 14
      const m = 1 / (p[i]! * w ** p[i + 1]!);
      const a = (p[i + 1]! * Math.PI) / 2;
      return [m * Math.cos(a), -m * Math.sin(a)];
    }
    case 'W': {
      // Semi-infinite diffusion: σ (1 − j) / √ω (Bard, Faulkner, Electrochemical Methods, 2nd ed., section 10.3)
      const m = p[i]! / Math.sqrt(w);
      return [m, -m];
    }
    case 'Wo': // finite length, reflecting boundary: R coth(√(jωτ)) / √(jωτ)
      return warburgFinite(p[i]!, w * p[i + 1]!, true);
    case 'Ws': // finite length, transmitting boundary: R tanh(√(jωτ)) / √(jωτ)
      return warburgFinite(p[i]!, w * p[i + 1]!, false);
  }
}

function nodeZ(n: Node, w: number, p: ArrayLike<number>): Cx {
  if (n.t === 'el') return elementZ(n.el, w, p, n.i);
  let re = 0;
  let im = 0;
  for (const c of n.c) {
    const z = nodeZ(c, w, p);
    if (n.t === 's') {
      re += z[0];
      im += z[1];
    } else {
      const m = z[0] * z[0] + z[1] * z[1];
      re += z[0] / m;
      im -= z[1] / m;
    }
  }
  if (n.t === 's') return [re, im];
  const m = re * re + im * im;
  return [re / m, -im / m];
}

/** Impedance [Z', Z"] of the circuit at f_Hz for the parameter values p. */
export function impedance(c: Circuit, f_Hz: number, p: ArrayLike<number>): Cx {
  return nodeZ(c.root, 2 * Math.PI * f_Hz, p);
}

// ---- ready circuits ----------------------------------------------------------

export type CircuitId = 'randles' | 'randlesCpe' | 'randlesW' | 'twoRc' | 'rrc' | 'custom';

export interface ReadyCircuit {
  id: Exclude<CircuitId, 'custom'>;
  code: string;
  /** Symbols shown for the parameters, in the order of the code. */
  symbols: string[];
  /** Semicircles: indices of R, of C or Q, and of α (−1 for an ideal capacitor). */
  arcs: [number, number, number][];
}

/** R + RC and Randles have the same formula; only the names of the elements differ (DECISIONS A-038). */
export const CIRCUITS: ReadyCircuit[] = [
  { id: 'randles', code: 'R0-p(R1,C1)', symbols: ['Rs', 'Rct', 'Cdl'], arcs: [[1, 2, -1]] },
  { id: 'randlesCpe', code: 'R0-p(R1,CPE1)', symbols: ['Rs', 'Rct', 'Q', 'α'], arcs: [[1, 2, 3]] },
  { id: 'randlesW', code: 'R0-p(R1-W1,C1)', symbols: ['Rs', 'Rct', 'σ', 'Cdl'], arcs: [[1, 3, -1]] },
  { id: 'twoRc', code: 'R0-p(R1,C1)-p(R2,C2)', symbols: ['Rs', 'R1', 'C1', 'R2', 'C2'], arcs: [[1, 2, -1], [3, 4, -1]] },
  { id: 'rrc', code: 'R0-p(R1,C1)', symbols: ['R0', 'R1', 'C1'], arcs: [[1, 2, -1]] },
];

export function readyCircuit(id: CircuitId): ReadyCircuit | undefined {
  return CIRCUITS.find((c) => c.id === id);
}

/** Frequency of the top of a semicircle: ω = (R Q)^(−1/α), for a capacitor 1/(RC) (Orazem, Tribollet, chapter 14). */
export function apexHz(R: number, Q: number, alpha = 1): number {
  return (R * Q) ** (-1 / alpha) / (2 * Math.PI);
}

/** Capacitance of a CPE in parallel with R: C = Q ω_max^(α−1) (Hsu, Mansfeld, Corrosion 57 (2001) 747). */
export function cpeCapacitance(R: number, Q: number, alpha: number): number {
  return Q * (2 * Math.PI * apexHz(R, Q, alpha)) ** (alpha - 1);
}
