/**
 * CSV files of measurements, in the layout of potctl (firmware DECISIONS
 * D-068, tools/potctl/potctl/csvio.py), so files from the app and from potctl
 * can be read by both (DECISIONS A-016):
 *
 *   # key: value          metadata (command, parameters, device, ack, done)
 *   n,t_us,E_mV,I_nA,ovl  header: the "pt" fields of the technique
 *   0,100000,-199.85,...  one row per point
 *
 * Metadata values: text as it is (one line), anything else as JSON. Fields of
 * info, ack and done carry the prefixes "info.", "ack.", "done.".
 * Standard: comma, decimal point, UTF-8 without BOM (potctl, pandas
 * read_csv(path, comment="#"), LibreOffice). Excel PL variant (firmware Q-012,
 * DECISIONS A-017): semicolon, decimal comma and a BOM, opens with a double
 * click in a Polish Excel. Reading takes both and finds the variant itself.
 * Lines starting with "#" may also stand after the rows (live recording writes
 * the end metadata there, DECISIONS A-019).
 */
import { TECHNIQUES, type Msg, type Params, type Technique } from '../proto/protocol';
import { COLUMNS, Measurement, SKIP_FIELDS, type MeasurementOutcome, type SavedMeasurement } from '../tech/measurement';

/** Version of this file layout (metadata key "ad5940app_csv"). */
export const CSV_FORMAT = 1;

export interface CsvOptions {
  /** Semicolon, decimal comma and BOM for a Polish Excel. */
  excel?: boolean;
  /** App version and git commit for the metadata. */
  app?: { version: string; git: string };
}

export class FileFormatError extends Error {
  constructor(
    /** i18n key of the reason. */
    readonly key: string,
    readonly vars: Record<string, string | number> = {},
  ) {
    super(`${key} ${JSON.stringify(vars)}`);
  }
}

export type Meta = [string, unknown][];

function appInfo(o: CsvOptions): { version: string; git: string } {
  if (o.app) return o.app;
  return { version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '?', git: typeof __APP_GIT__ === 'string' ? __APP_GIT__ : '?' };
}

/** Metadata value: text as it is (on one line), anything else as JSON (potctl meta_text). */
export function metaText(value: unknown): string {
  if (typeof value === 'string') return value.split(/\r?\n/).join(' ');
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  return JSON.stringify(value, (_k, v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? null : v)) ?? 'null';
}

function prefixed(prefix: string, msg: Msg | null): Meta {
  return Object.entries(msg ?? {})
    .filter(([k]) => !SKIP_FIELDS.has(k))
    .map(([k, v]) => [`${prefix}.${k}`, v]);
}

/** Metadata known at the start (after the ack). */
export function startMeta(m: Measurement, o: CsvOptions = {}): Meta {
  const app = appInfo(o);
  const meta: Meta = [
    ['ad5940app_csv', CSV_FORMAT],
    ['app', app.version],
    ['app_git', app.git],
    ['command', m.tech],
    ['params', m.params],
    ['name', m.name],
  ];
  if (m.note) meta.push(['note', m.note]);
  meta.push(['started', m.startedAt]);
  meta.push(...m.extra);
  meta.push(...prefixed('info', m.device));
  meta.push(...prefixed('ack', m.ack));
  return meta;
}

/** Metadata known at the end: the result, the "done" fields and the row count. */
export function endMeta(m: Measurement, rows: number, keepEvery = m.keepEvery): Meta {
  const meta: Meta = [['result', m.resultText]];
  if (m.finishedAt) meta.push(['finished', m.finishedAt]);
  meta.push(['points', rows]);
  if (keepEvery > 1) {
    meta.push(['points_received', m.received]);
    meta.push(['keep_every', keepEvery]);
  }
  meta.push(...prefixed('done', m.done));
  return meta;
}

export function metaLines(meta: Meta): string {
  return meta.map(([k, v]) => `# ${k}: ${metaText(v)}\n`).join('');
}

function cell(v: number, excel: boolean): string {
  if (!Number.isFinite(v)) return '';
  const s = String(v);
  return excel ? s.replace('.', ',') : s;
}

/** One CSV row of a pt line, with the given columns (for live recording). */
export function ptRow(pt: Msg, fields: string[], excel = false): string {
  const sep = excel ? ';' : ',';
  return (
    fields
      .map((f) => {
        const v = pt[f];
        if (f === 'ovl') return v === true ? '1' : '0';
        if (typeof v === 'boolean') return v ? '1' : '0';
        return typeof v === 'number' ? cell(v, excel) : '';
      })
      .join(sep) + '\n'
  );
}

export function headerRow(fields: string[], excel = false): string {
  return fields.join(excel ? ';' : ',') + '\n';
}

/** The whole file as parts (for a Blob), all metadata at the top. */
export function measurementCsv(m: Measurement, o: CsvOptions = {}): string[] {
  const excel = !!o.excel;
  const sep = excel ? ';' : ',';
  const parts: string[] = [];
  if (excel) parts.push('﻿');
  parts.push(metaLines([...startMeta(m, o), ...endMeta(m, m.length)]));
  parts.push(headerRow(m.fields, excel));
  const cols = m.fields.map((f) => m.cols[f]!);
  const n = m.length;
  const CHUNK = 10_000;
  for (let i0 = 0; i0 < n; i0 += CHUNK) {
    const lines: string[] = [];
    const i1 = Math.min(n, i0 + CHUNK);
    for (let i = i0; i < i1; i++) lines.push(cols.map((c) => cell(c[i]!, excel)).join(sep));
    parts.push(lines.join('\n') + '\n');
  }
  return parts;
}

// ---- reading ---------------------------------------------------------------

/** Metadata values that stay text even when they look like JSON (a serial "1234"). */
const TEXT_KEYS = new Set(['app', 'app_git', 'potctl', 'name', 'note', 'result', 'port', 'info.fw', 'info.git', 'info.serial', 'info.board']);
/** Keys this app reads itself; the rest is kept as "extra". */
const OWN_KEYS = new Set(['ad5940app_csv', 'potctl_csv', 'potctl', 'app', 'app_git', 'command', 'params', 'name', 'note', 'started', 'finished', 'result', 'points', 'points_received', 'keep_every']);
const OUTCOMES = new Set(['ok', 'aborted', 'error', 'timeout', 'lost', 'restarted', 'rejected']);

/** Metadata value as JSON when it parses, else the text (potctl CsvData.meta_value). */
export function metaValue(key: string, text: string): unknown {
  if (TEXT_KEYS.has(key)) return text;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function date(text: string | undefined): Date | null {
  if (!text) return null;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseResult(text: string | undefined): { outcome: MeasurementOutcome | null; message: string } {
  if (!text) return { outcome: null, message: '' };
  const i = text.indexOf(':');
  const head = (i < 0 ? text : text.slice(0, i)).trim();
  if (!OUTCOMES.has(head)) return { outcome: null, message: text };
  return { outcome: head as MeasurementOutcome, message: i < 0 ? '' : text.slice(i + 1).trim() };
}

export function baseName(file: string): string {
  return file.replace(/^.*[\\/]/, '').replace(/\.(csv|json|txt)$/i, '');
}

/** Read a CSV file of potctl or of this app. Throws FileFormatError. */
export function parseCsv(text: string, file = ''): SavedMeasurement {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const meta = new Map<string, string>();
  const data: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.startsWith('#')) {
      const body = line.slice(1).trim();
      const i = body.indexOf(':');
      if (i > 0) meta.set(body.slice(0, i).trim(), body.slice(i + 1).trim());
      continue;
    }
    if (line.trim()) data.push(line);
  }
  const cmd = meta.get('command');
  if (!cmd) throw new FileFormatError('file.noCommand');
  if (!(TECHNIQUES as readonly string[]).includes(cmd)) throw new FileFormatError('file.badTech', { tech: cmd });
  const tech = cmd as Technique;
  const header = data.shift();
  if (header === undefined) throw new FileFormatError('file.noHeader');
  const excel = header.includes(';');
  const sep = excel ? ';' : ',';
  const fields = header.split(sep).map((s) => s.trim().replace(/^"(.*)"$/, '$1'));
  if (!fields.includes('t_us')) throw new FileFormatError('file.noColumn', { col: 't_us' });
  for (const f of COLUMNS[tech]) {
    if (f !== 'ovl' && f !== 'n' && !fields.includes(f)) throw new FileFormatError('file.noColumn', { col: f });
  }
  const cols: Record<string, number[]> = {};
  for (const f of fields) cols[f] = [];
  for (let r = 0; r < data.length; r++) {
    const cells = data[r]!.split(sep);
    if (cells.length !== fields.length) throw new FileFormatError('file.badRow', { row: r + 1, n: cells.length, m: fields.length });
    for (let c = 0; c < fields.length; c++) {
      let s = cells[c]!.trim();
      if (excel) s = s.replace(',', '.');
      cols[fields[c]!]!.push(s === '' ? NaN : Number(s));
    }
  }
  const obj = (prefix: string): Msg | null => {
    const out = {} as Msg;
    let any = false;
    for (const [k, v] of meta) {
      if (!k.startsWith(prefix + '.')) continue;
      out[k.slice(prefix.length + 1)] = metaValue(k, v) as Msg[string];
      any = true;
    }
    return any ? out : null;
  };
  let params: Params = {};
  const pText = meta.get('params');
  if (pText) {
    const p = metaValue('params', pText);
    if (p && typeof p === 'object' && !Array.isArray(p)) params = p as Params;
    else throw new FileFormatError('file.badMeta', { key: 'params' });
  }
  const extra: [string, unknown][] = [];
  for (const [k, v] of meta) {
    if (OWN_KEYS.has(k) || /^(info|ack|done)\./.test(k)) continue;
    extra.push([k, v]);
  }
  const { outcome, message } = parseResult(meta.get('result'));
  const n = data.length;
  const keepEvery = Number(meta.get('keep_every') ?? 1);
  const received = Number(meta.get('points_received') ?? n);
  return {
    tech,
    params,
    device: obj('info'),
    ack: obj('ack'),
    done: obj('done'),
    outcome,
    message,
    startedAt: date(meta.get('started')) ?? new Date(NaN),
    finishedAt: date(meta.get('finished')),
    name: meta.get('name') || baseName(file) || tech.toUpperCase(),
    note: meta.get('note') ?? '',
    fields,
    cols,
    keepEvery: Number.isFinite(keepEvery) ? keepEvery : 1,
    received: Number.isFinite(received) ? received : n,
    extra,
    file,
  };
}
