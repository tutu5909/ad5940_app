/**
 * JSON files of measurements (DECISIONS A-016): one object with the metadata
 * and the points in columns. Not a potctl format; meant for scripts and for
 * loading back into the app without loss. NaN is written as null.
 *
 * {
 *   "format": "ad5940app-measurement", "version": 1,
 *   "app": {"version", "git"}, "command": "cv", "params": {...},
 *   "name", "note", "started", "finished", "result", "outcome", "message",
 *   "points", "points_received", "keep_every",
 *   "info": {...}, "ack": {...}, "done": {...}, "extra": {...},
 *   "analysis": {...},   only after an analysis (src/analysis/result.ts); older app versions ignore it
 *   "columns": ["n", "t_us", ...], "data": {"n": [...], "t_us": [...], ...}
 * }
 */
import { readAnalysis } from '../analysis/result';
import { TECHNIQUES, type Msg, type Params, type Technique } from '../proto/protocol';
import { COLUMNS, SKIP_FIELDS, type Measurement, type MeasurementOutcome, type SavedMeasurement } from '../tech/measurement';
import { baseName, FileFormatError, type CsvOptions } from './csv';

export const JSON_FORMAT = 'ad5940app-measurement';
export const JSON_VERSION = 1;

const OUTCOMES = new Set(['ok', 'aborted', 'error', 'timeout', 'lost', 'restarted', 'rejected']);

function clean(msg: Msg | null): Msg | null {
  if (!msg) return null;
  return Object.fromEntries(Object.entries(msg).filter(([k]) => !SKIP_FIELDS.has(k))) as Msg;
}

function iso(d: Date | null): string | null {
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
}

export function measurementJson(m: Measurement, o: CsvOptions = {}): string {
  const app = o.app ?? { version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '?', git: typeof __APP_GIT__ === 'string' ? __APP_GIT__ : '?' };
  const data: Record<string, (number | null)[]> = {};
  for (const f of m.fields) data[f] = m.cols[f]!.map((v) => (Number.isFinite(v) ? v : null));
  const doc = {
    format: JSON_FORMAT,
    version: JSON_VERSION,
    app,
    command: m.tech,
    params: m.params,
    name: m.name,
    note: m.note,
    started: iso(m.startedAt),
    finished: iso(m.finishedAt),
    result: m.resultText,
    outcome: m.outcome,
    message: m.message,
    points: m.length,
    points_received: m.received,
    keep_every: m.keepEvery,
    info: clean(m.device),
    ack: clean(m.ack),
    done: clean(m.done),
    extra: Object.fromEntries(m.extra),
    ...(m.analysis ? { analysis: m.analysis } : {}),
    columns: m.fields,
    data,
  };
  // Columns on one line each: the file stays readable and small.
  const head = JSON.stringify({ ...doc, data: undefined }, null, 1).replace(/\n\}$/, '');
  const cols = m.fields.map((f) => ` ${JSON.stringify(f)}: ${JSON.stringify(data[f])}`).join(',\n');
  return `${head},\n "data": {\n${cols}\n }\n}\n`;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Read a JSON file of this app. Throws FileFormatError. */
export function parseJson(text: string, file = ''): SavedMeasurement {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    throw new FileFormatError('file.badJson', { msg: e instanceof Error ? e.message : String(e) });
  }
  if (!isObj(doc) || doc.format !== JSON_FORMAT) throw new FileFormatError('file.notOurs');
  if (doc.version !== JSON_VERSION) throw new FileFormatError('file.version', { v: String(doc.version) });
  const cmd = String(doc.command);
  if (!(TECHNIQUES as readonly string[]).includes(cmd)) throw new FileFormatError('file.badTech', { tech: cmd });
  const tech = cmd as Technique;
  if (!Array.isArray(doc.columns) || !isObj(doc.data)) throw new FileFormatError('file.noColumn', { col: 'columns' });
  const fields = doc.columns.map(String);
  const cols: Record<string, number[]> = {};
  let n = -1;
  for (const f of fields) {
    const a = doc.data[f];
    if (!Array.isArray(a)) throw new FileFormatError('file.noColumn', { col: f });
    if (n >= 0 && a.length !== n) throw new FileFormatError('file.badLength', { col: f });
    n = a.length;
    cols[f] = a.map((v) => (typeof v === 'number' ? v : NaN));
  }
  for (const f of COLUMNS[tech]) if (f !== 'ovl' && f !== 'n' && !cols[f]) throw new FileFormatError('file.noColumn', { col: f });
  const outcome = typeof doc.outcome === 'string' && OUTCOMES.has(doc.outcome) ? (doc.outcome as MeasurementOutcome) : null;
  const date = (v: unknown): Date | null => (typeof v === 'string' && !Number.isNaN(new Date(v).getTime()) ? new Date(v) : null);
  return {
    tech,
    params: isObj(doc.params) ? (doc.params as Params) : {},
    device: isObj(doc.info) ? (doc.info as Msg) : null,
    ack: isObj(doc.ack) ? (doc.ack as Msg) : null,
    done: isObj(doc.done) ? (doc.done as Msg) : null,
    outcome,
    message: typeof doc.message === 'string' ? doc.message : '',
    startedAt: date(doc.started) ?? new Date(NaN),
    finishedAt: date(doc.finished),
    name: typeof doc.name === 'string' && doc.name ? doc.name : baseName(file) || tech.toUpperCase(),
    note: typeof doc.note === 'string' ? doc.note : '',
    fields,
    cols,
    keepEvery: typeof doc.keep_every === 'number' ? doc.keep_every : 1,
    received: typeof doc.points_received === 'number' ? doc.points_received : Math.max(n, 0),
    extra: isObj(doc.extra) ? Object.entries(doc.extra) : [],
    analysis: readAnalysis(doc.analysis, tech),
    file,
  };
}
