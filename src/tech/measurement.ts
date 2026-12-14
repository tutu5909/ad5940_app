/**
 * One measurement: parameters, the plan from the ack, points in columns and
 * the end. Columns are plain arrays of numbers (NaN where a point has no
 * value), ready for uPlot and for saving (ROADMAP A4).
 */
import type { LongResult, Outcome } from '../proto/client';
import type { Msg, Params, Technique } from '../proto/protocol';

/** Known point fields per technique (PROTOCOL.md, "Linia pt" and EIS). */
export const COLUMNS: Record<Technique, string[]> = {
  ocp: ['t_s', 'E_mV'],
  ca: ['t_s', 'E_mV', 'I_nA', 'ovl'],
  cv: ['t_s', 'E_mV', 'I_nA', 'ovl'],
  lsv: ['t_s', 'E_mV', 'I_nA', 'ovl'],
  dpv: ['t_s', 'E_mV', 'I_nA', 'I1_nA', 'I2_nA', 'ovl'],
  swv: ['t_s', 'E_mV', 'I_nA', 'I1_nA', 'I2_nA', 'ovl'],
  eis: ['t_s', 'f_Hz', 'Zre_ohm', 'Zim_ohm', 'Zmag_ohm', 'phase_deg', 'ovl'],
};

const SKIP = new Set(['type', 'id', 'cmd', 'n', 't_us']);

export type RunState = 'starting' | 'running' | 'finished';

export class Measurement {
  readonly cols: Record<string, number[]> = {};
  ack: Msg | null = null;
  done: Msg | null = null;
  outcome: Outcome | 'rejected' | null = null;
  message = '';
  state: RunState = 'starting';
  readonly startedAt = new Date();
  finishedAt: Date | null = null;
  /** Bumped on every change; plots redraw when it moves. */
  version = 0;
  nOvl = 0;

  constructor(
    readonly tech: Technique,
    readonly params: Params,
    /** Device "info" at the start (fw, serial ...), for saved files. */
    readonly device: Msg | null,
  ) {
    for (const c of COLUMNS[tech]) this.cols[c] = [];
  }

  get length(): number {
    return this.cols.t_s!.length;
  }

  /** Planned number of points (from the ack), or null before it. */
  get planned(): number | null {
    const n = Number(this.ack?.n_points);
    return Number.isFinite(n) ? n : null;
  }

  setAck(ack: Msg): void {
    this.ack = ack;
    this.state = 'running';
    this.version++;
  }

  addPoint(pt: Msg): void {
    const n = this.length;
    const t = Number(pt.t_us);
    this.cols.t_s!.push(Number.isFinite(t) ? t / 1e6 : NaN);
    for (const [k, v] of Object.entries(pt)) {
      if (SKIP.has(k)) continue;
      let col = this.cols[k];
      if (!col) {
        // A field this app does not know (newer firmware): keep it for saving.
        if (typeof v !== 'number' && typeof v !== 'boolean') continue;
        col = this.cols[k] = new Array<number>(n).fill(NaN);
      }
      col.push(typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'number' ? v : NaN);
    }
    if (pt.ovl === true) this.nOvl++;
    // Columns this point did not have.
    for (const col of Object.values(this.cols)) {
      if (col.length === n) col.push(col === this.cols.ovl ? 0 : NaN);
    }
    this.version++;
  }

  finish(res: LongResult | null, outcome?: Outcome | 'rejected', message?: string): void {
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
}
