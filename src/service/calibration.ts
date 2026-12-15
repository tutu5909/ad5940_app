/**
 * RTIA calibration (PROTOCOL.md, "Kalibracja RTIA (F6)"; firmware D-061 …
 * D-066): the rows of cal_get and cal_rtia, their deviation from nominal and
 * a CSV report. The list of ranges always comes from the device (cal_get),
 * never from the app.
 */
import { headerRow, metaLines, type Meta } from '../files/csv';
import type { Msg } from '../proto/protocol';

export interface CalRow {
  rtia_ohm: number;
  nom_ohm: number;
  /** Measured value, null when not calibrated or the measurement failed. */
  cal_ohm: number | null;
  /** cal_get: the RTIA the measurements use (cal or nominal, plus RLOAD part). */
  eff_ohm: number | null;
  /** Deviation of cal from nominal in %, from the device or computed. */
  dev_pct: number | null;
  /** cal_rtia: false when the range failed (then msg says why). */
  ok: boolean | null;
  msg: string;
  low_accuracy: boolean;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function calRow(line: Msg): CalRow | null {
  if (line.type !== 'cal') return null;
  const rtia = num(line.rtia_ohm);
  const nom = num(line.nom_ohm);
  if (rtia === null || nom === null) return null;
  const cal = num(line.cal_ohm);
  const dev = num(line.dev_pct) ?? (cal !== null && nom > 0 ? ((cal - nom) / nom) * 100 : null);
  return {
    rtia_ohm: rtia,
    nom_ohm: nom,
    cal_ohm: cal,
    eff_ohm: num(line.eff_ohm),
    dev_pct: dev,
    ok: typeof line.ok === 'boolean' ? line.ok : null,
    msg: typeof line.msg === 'string' ? line.msg : '',
    low_accuracy: line.low_accuracy === true,
  };
}

export function calRows(lines: Msg[]): CalRow[] {
  return lines.map(calRow).filter((r): r is CalRow => r !== null);
}

/** What cal_get says about the stored calibration. */
export interface CalState {
  /** "flash": stored calibration in use; "none": nominal values. */
  source: string;
  /** Only with "none": why (empty, crc, magic, size, version, chipid, value, flash). */
  reason: string;
  n: number;
  n_cal: number;
  chipid: number | null;
}

export function calState(ack: Msg): CalState {
  return {
    source: typeof ack.source === 'string' ? ack.source : '?',
    reason: typeof ack.reason === 'string' ? ack.reason : '',
    n: num(ack.n) ?? 0,
    n_cal: num(ack.n_cal) ?? 0,
    chipid: num(ack.chipid),
  };
}

/** Reasons of cal_get "none" this app has texts for (PROTOCOL.md). */
export const CAL_REASONS = ['empty', 'crc', 'magic', 'size', 'version', 'chipid', 'value', 'flash'];

export const REPORT_COLUMNS = ['rtia_ohm', 'nom_ohm', 'cal_ohm', 'eff_ohm', 'dev_pct', 'ok', 'low_accuracy', 'msg'];

/** CSV report of a calibration table (same "# key: value" header as measurement files). */
export function calReportCsv(meta: Meta, rows: CalRow[]): string {
  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'boolean') return v ? '1' : '0';
    if (typeof v === 'number') return Number.isFinite(v) ? String(Number(v.toPrecision(10))) : '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = rows.map((r) => REPORT_COLUMNS.map((c) => cell(r[c as keyof CalRow])).join(',') + '\n').join('');
  return metaLines(meta) + headerRow(REPORT_COLUMNS) + body;
}

/** I2C address as hex, like i2cdetect: 60 -> 0x3C. */
export function hexAddr(a: number): string {
  return '0x' + a.toString(16).toUpperCase().padStart(2, '0');
}
