/**
 * Messages for people, not programmers (ROADMAP A8, DECISIONS A-035): what
 * happened, in plain words, and what to do next. The technical text (the
 * firmware's err, the outcome code) stays in "detail", shown in the advanced
 * interface and always written to the communication log. The firmware's own
 * messages are not changed.
 */
import { hasText, t, type TextKey } from './i18n';
import type { Msg } from './proto/protocol';
import type { Measurement } from './tech/measurement';

export type FriendlyLevel = 'error' | 'warn' | 'info';

export interface Friendly {
  /** Message id: i18n keys msg.<id> (title) and msg.<id>.todo (what to do). */
  id: string;
  level: FriendlyLevel;
  vars: Record<string, string | number>;
  /** Technical details (advanced interface only). */
  detail?: string;
}

/** Firmware err codes (ad5940_firmware docs/PROTOCOL.md, "Błędy"). */
export const ERR_CODES = ['bad_json', 'bad_request', 'unknown_cmd', 'bad_param', 'busy', 'not_available', 'hw_error', 'line_too_long', 'internal'] as const;
/** Every message id, for the tests (each has a title and a "what to do" in both languages). */
export const FRIENDLY_IDS = [
  ...ERR_CODES.map((c) => `err.${c}`),
  'err.other',
  'run.aborted',
  'run.timeout',
  'run.lost',
  'run.restarted',
  'run.error',
  'warn.ovl',
  'warn.settling',
  'warn.rcal',
  'warn.other',
  'warn.lowAcc',
  'warn.thinned',
  'conn.noAnswer',
  'conn.lost',
  'conn.cancelled',
  'conn.protoMismatch',
  'conn.unsupported',
  'seq.ocpFailed',
  'seq.eisInvalid',
] as const;

export function title(f: Friendly): string {
  return t(`msg.${f.id}` as TextKey, f.vars);
}

export function todo(f: Friendly): string {
  return t(`msg.${f.id}.todo` as TextKey, f.vars);
}

/** Human name of a protocol parameter: the form label when there is one. */
export function paramLabel(param: unknown): string {
  const p = typeof param === 'string' ? param : '';
  const key = `f.${p}`;
  return hasText(key) ? t(key) : p || '?';
}

/** An err reply of the firmware. */
export function friendlyErr(reply: Msg | null | undefined, detail = ''): Friendly {
  const code = String(reply?.code ?? '');
  const id = (ERR_CODES as readonly string[]).includes(code) ? `err.${code}` : 'err.other';
  return { id, level: 'error', vars: { field: paramLabel(reply?.param) }, detail };
}

/** How a finished measurement ended, or null when it ended well. */
export function friendlyRun(m: Measurement): Friendly | null {
  if (m.state !== 'finished' || m.outcome === 'ok') return null;
  const detail = m.resultText;
  if (m.outcome === 'rejected') return friendlyErr(m.failure, detail);
  if (m.outcome === 'aborted') return { id: 'run.aborted', level: 'info', vars: { n: m.received }, detail };
  const id = m.outcome === 'timeout' || m.outcome === 'lost' || m.outcome === 'restarted' ? `run.${m.outcome}` : 'run.error';
  return { id, level: 'error', vars: { n: m.received }, detail };
}

/** Warnings of a measurement: from its ack, points over the range, thinned memory. */
export function friendlyWarns(m: Measurement): Friendly[] {
  const out: Friendly[] = [];
  const ack = m.ack;
  if (m.nOvl > 0) out.push({ id: 'warn.ovl', level: 'warn', vars: { n: m.nOvl } });
  if (ack && typeof ack.warn === 'string') {
    // The firmware's two warnings (tech.c settle_warn; eis.c RCAL signal), PROTOCOL.md "ack".
    const w = ack.warn;
    const id = /^settling/i.test(w) ? 'warn.settling' : /RCAL/i.test(w) ? 'warn.rcal' : 'warn.other';
    out.push({ id, level: 'warn', vars: {}, detail: w });
  }
  // PROTOCOL.md: low_accuracy must be shown (D-079, HW-047).
  if (ack?.low_accuracy === true) out.push({ id: 'warn.lowAcc', level: 'warn', vars: {}, detail: `RTIA ${String(ack.rtia_ohm ?? '?')} Ω, low_accuracy` });
  if (m.keepEvery > 1) out.push({ id: 'warn.thinned', level: 'info', vars: { k: m.keepEvery } });
  return out;
}

export function friendlyConn(id: 'noAnswer' | 'lost' | 'cancelled' | 'protoMismatch' | 'unsupported', vars: Record<string, string | number> = {}, detail = ''): Friendly {
  return { id: `conn.${id}`, level: id === 'cancelled' ? 'info' : id === 'protoMismatch' ? 'warn' : 'error', vars, detail };
}
