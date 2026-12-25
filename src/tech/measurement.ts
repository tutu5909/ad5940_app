/**
 * One measurement: parameters, the plan from the ack, points in columns and
 * the end. Columns hold the "pt" fields as the device sent them (n, t_us, ...),
 * as plain arrays of numbers (NaN where a point has no value), plus t_s for
 * the plots. Saving and loading: src/files (DECISIONS A-016).
 *
 * Memory: above maxPoints rows (default MEM_MAX_POINTS) the measurement keeps
 * every 2nd row and from then on every 2nd point received, then every 4th and
 * so on (DECISIONS A-018). keepEvery says how many points one row stands for.
 * The full data of such a run go to a file only with live recording.
 */
import type { LongResult, Outcome } from '../proto/client';
import type { Analysis } from '../analysis/result';
import type { Msg, Params, Technique } from '../proto/protocol';

/**
 * Saved columns per technique, in this order (PROTOCOL.md, "Linia pt" and EIS;
 * the same as potctl csvio.COLUMNS, firmware DECISIONS D-068). Fields of a pt
 * line that are not listed go after them.
 */
export const COLUMNS: Record<Technique, string[]> = {
  ocp: ['n', 't_us', 'E_mV', 'ovl'],
  ca: ['n', 't_us', 'E_mV', 'I_nA', 'ovl'],
  cv: ['n', 't_us', 'E_mV', 'I_nA', 'ovl'],
  lsv: ['n', 't_us', 'E_mV', 'I_nA', 'ovl'],
  dpv: ['n', 't_us', 'E_mV', 'I_nA', 'I1_nA', 'I2_nA', 'ovl'],
  swv: ['n', 't_us', 'E_mV', 'I_nA', 'I1_nA', 'I2_nA', 'ovl'],
  eis: ['n', 't_us', 'f_Hz', 'Zre_ohm', 'Zim_ohm', 'Zmag_ohm', 'phase_deg', 'ovl'],
};

/** Fields of a pt line that are not data (potctl csvio._SKIP_FIELDS). */
export const SKIP_FIELDS = new Set(['type', 'id', 'cmd']);

/** Rows kept in memory before the measurement thins itself (about 60 MB for CV). */
export const MEM_MAX_POINTS = 1_000_000;

export type RunState = 'starting' | 'running' | 'finished';
export type MeasurementOutcome = Outcome | 'rejected';

/** Where a measurement came from. */
export type Source = { kind: 'live' } | { kind: 'file'; file: string };

let nextId = 1;

function hhmmss(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Everything a saved file holds; Measurement.restore builds a measurement from it. */
export interface SavedMeasurement {
  tech: Technique;
  params: Params;
  device: Msg | null;
  ack: Msg | null;
  done: Msg | null;
  outcome: MeasurementOutcome | null;
  message: string;
  startedAt: Date;
  finishedAt: Date | null;
  name: string;
  note: string;
  /** Saved columns in file order. */
  fields: string[];
  /** One array per field, all of the same length. */
  cols: Record<string, number[]>;
  keepEvery: number;
  received: number;
  /** Other metadata of the file (sim_cell, port ...), kept for saving again. */
  extra: [string, unknown][];
  /** Result of the analysis (JSON files only). */
  analysis?: Analysis | null;
  file: string;
}

export class Measurement {
  readonly id = nextId++;
  readonly cols: Record<string, number[]> = {};
  /** Saved columns in order: the technique's, then unknown fields as they come. */
  readonly fields: string[];
  ack: Msg | null = null;
  done: Msg | null = null;
  outcome: MeasurementOutcome | null = null;
  message = '';
  /** The err reply of the device when it rejected the command (for the message shown to people). */
  failure: Msg | null = null;
  state: RunState = 'starting';
  startedAt = new Date();
  finishedAt: Date | null = null;
  /** Bumped on every change; plots redraw when it moves. */
  version = 0;
  nOvl = 0;
  /** Points received from the device (or in the file). */
  received = 0;
  /** One kept row per this many points received (1 = all kept). */
  keepEvery = 1;
  name: string;
  note = '';
  source: Source = { kind: 'live' };
  extra: [string, unknown][] = [];
  /** Result of the analysis of the finished data (EIS fit), or null. */
  analysis: Analysis | null = null;

  constructor(
    readonly tech: Technique,
    readonly params: Params,
    /** Device "info" at the start (fw, serial ...), for saved files. */
    readonly device: Msg | null,
    private readonly maxPoints = MEM_MAX_POINTS,
  ) {
    this.fields = [...COLUMNS[tech]];
    for (const c of this.fields) this.cols[c] = [];
    this.cols.t_s = [];
    this.name = `${tech.toUpperCase()} ${hhmmss(this.startedAt)}`;
  }

  /** A measurement from a file: finished, with its columns as saved. */
  static restore(s: SavedMeasurement): Measurement {
    const m = new Measurement(s.tech, s.params, s.device);
    m.fields.length = 0;
    for (const k of Object.keys(m.cols)) delete m.cols[k];
    for (const f of s.fields) {
      m.fields.push(f);
      m.cols[f] = s.cols[f] ?? [];
    }
    const n = m.fields.length ? m.cols[m.fields[0]!]!.length : 0;
    for (const f of COLUMNS[s.tech]) if (!m.cols[f]) m.cols[f] = new Array<number>(n).fill(f === 'ovl' ? 0 : NaN);
    m.cols.t_s = m.cols.t_us!.map((v) => v / 1e6);
    m.ack = s.ack;
    m.done = s.done;
    m.outcome = s.outcome;
    m.message = s.message;
    m.state = 'finished';
    m.startedAt = s.startedAt;
    m.finishedAt = s.finishedAt;
    m.name = s.name;
    m.note = s.note;
    m.source = { kind: 'file', file: s.file };
    m.extra = s.extra;
    m.analysis = s.analysis ?? null;
    m.keepEvery = Math.max(1, Math.floor(s.keepEvery) || 1);
    m.received = Math.max(s.received, n);
    m.nOvl = m.cols.ovl!.filter((v) => v === 1).length;
    return m;
  }

  get length(): number {
    return this.cols.t_s!.length;
  }

  /** Planned number of points (from the ack), or null before it. */
  get planned(): number | null {
    const n = Number(this.ack?.n_points);
    return Number.isFinite(n) ? n : null;
  }

  get running(): boolean {
    return this.state !== 'finished';
  }

  setAck(ack: Msg): void {
    this.ack = ack;
    this.state = 'running';
    this.version++;
  }

  addPoint(pt: Msg): void {
    if (pt.ovl === true) this.nOvl++;
    const keep = this.received % this.keepEvery === 0;
    this.received++;
    this.version++;
    if (!keep) return;
    const n = this.length;
    const t = Number(pt.t_us);
    this.cols.t_s!.push(Number.isFinite(t) ? t / 1e6 : NaN);
    for (const [k, v] of Object.entries(pt)) {
      if (SKIP_FIELDS.has(k) || k === 't_s') continue;
      let col = this.cols[k];
      if (!col) {
        // A field this app does not know (newer firmware): keep it for saving.
        if (typeof v !== 'number' && typeof v !== 'boolean') continue;
        col = this.cols[k] = new Array<number>(n).fill(NaN);
        this.fields.push(k);
      }
      col.push(typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'number' ? v : NaN);
    }
    // Columns this point did not have.
    for (const [k, col] of Object.entries(this.cols)) {
      if (col.length === n) col.push(k === 'ovl' ? 0 : NaN);
    }
    if (this.length >= this.maxPoints) this.thin();
  }

  /** Keep every 2nd row; later points are kept at the same spacing. */
  private thin(): void {
    for (const [k, col] of Object.entries(this.cols)) {
      const out: number[] = [];
      for (let i = 0; i < col.length; i += 2) out.push(col[i]!);
      this.cols[k] = out;
    }
    this.keepEvery *= 2;
  }

  /** Keep (or drop) the analysis; plots redraw. */
  setAnalysis(a: Analysis | null): void {
    this.analysis = a;
    this.version++;
  }

  finish(res: LongResult | null, outcome?: MeasurementOutcome, message?: string): void {
    this.state = 'finished';
    this.finishedAt = new Date();
    if (res) {
      this.done = res.done;
      this.outcome = res.outcome;
      this.message = res.message;
    } else {
      this.outcome = outcome ?? 'error';
      this.message = message ?? '';
    }
    this.version++;
  }

  /** Text of the result, as potctl writes it ("ok", "aborted: ..."). */
  get resultText(): string {
    const o = this.outcome ?? 'running';
    return this.message ? `${o}: ${this.message}` : o;
  }
}
