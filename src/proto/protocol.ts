/**
 * USB protocol v1, JSON Lines: building command lines and parsing device
 * lines. Source: ad5940_firmware docs/PROTOCOL.md (DECISIONS A-002).
 *
 * Forward compatibility (PROTOCOL.md, "Wersje protokołu"): unknown fields and
 * unknown line types are kept in the parsed object and ignored by callers,
 * never rejected.
 */

/** Protocol version this app speaks (PROTOCOL.md, "Wersje protokołu"). */
export const PROTO_VERSION = 1;

/** Host → device line limit without the line end, in UTF-8 bytes
 *  (PROTOCOL.md, "Transport"). Longer lines are rejected with line_too_long. */
export const MAX_CMD_LINE_BYTES = 255;

/** Flat objects only, at most 16 fields (PROTOCOL.md, "Komenda", limits of v1). */
export const MAX_CMD_FIELDS = 16;
/** Arrays are allowed only as lists of at most 16 numbers (same section). */
export const MAX_CMD_ARRAY_LEN = 16;

/** Measurement commands: ack with the plan, then "pt" lines, then "done". */
export const TECHNIQUES = ['ocp', 'ca', 'cv', 'lsv', 'dpv', 'swv', 'eis'] as const;
export type Technique = (typeof TECHNIQUES)[number];

/** Commands answered by ack, data lines and a final "done" (PROTOCOL.md, "Komendy wersji 1"). */
export const LONG_COMMANDS: readonly string[] = [...TECHNIQUES, 'selftest', 'cal_get', 'cal_rtia'];

/** Fields every response line starts with (PROTOCOL.md, "Odpowiedzi"). */
export const HEADER_FIELDS = ['type', 'id', 'cmd'] as const;

export type ParamValue = number | boolean | string | number[];
export type Params = Record<string, ParamValue>;

/** One parsed device line: the JSON object, with the original text in `raw`. */
export interface Msg {
  type: string;
  id?: number;
  cmd?: string;
  [key: string]: unknown;
}

export class EncodeError extends Error {
  constructor(message: string, readonly param?: string) {
    super(message);
    this.name = 'EncodeError';
  }
}

const utf8 = new TextEncoder();

export function byteLength(text: string): number {
  return utf8.encode(text).length;
}

function checkValue(key: string, value: unknown): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new EncodeError(`${key}: not a finite number`, key);
  } else if (Array.isArray(value)) {
    if (value.length > MAX_CMD_ARRAY_LEN) throw new EncodeError(`${key}: more than ${MAX_CMD_ARRAY_LEN} values`, key);
    for (const v of value) {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new EncodeError(`${key}: list of finite numbers expected`, key);
    }
  } else if (typeof value !== 'boolean' && typeof value !== 'string') {
    throw new EncodeError(`${key}: unsupported value type`, key);
  }
}

/**
 * Command line for the device, without the line end:
 * {"type":"cmd","id":N,"cmd":...,<params>}. Throws EncodeError when the line
 * breaks a limit of protocol v1 (the device would reject it anyway).
 */
export function encodeCmd(cmd: string, id: number | null, params: Params = {}): string {
  if (!/^[a-z0-9_]{1,32}$/.test(cmd)) throw new EncodeError(`bad command name: ${cmd}`);
  if (id !== null && !(Number.isSafeInteger(id) && id >= 0)) throw new EncodeError(`bad id: ${id}`);
  const obj: Record<string, unknown> = { type: 'cmd' };
  if (id !== null) obj.id = id;
  obj.cmd = cmd;
  for (const [key, value] of Object.entries(params)) {
    if ((HEADER_FIELDS as readonly string[]).includes(key)) throw new EncodeError(`parameter name ${key} is reserved`, key);
    checkValue(key, value);
    obj[key] = value;
  }
  if (Object.keys(obj).length > MAX_CMD_FIELDS) throw new EncodeError(`more than ${MAX_CMD_FIELDS} fields`);
  const line = JSON.stringify(obj);
  if (byteLength(line) > MAX_CMD_LINE_BYTES) throw new EncodeError(`line longer than ${MAX_CMD_LINE_BYTES} bytes`);
  return line;
}

/**
 * One device line as a Msg, or null when the line is blank or not a protocol
 * object (not JSON, not an object, no string "type").
 */
export function parseLine(text: string): Msg | null {
  const t = text.trim();
  if (!t) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(t);
  } catch {
    return null;
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;
  if (typeof rec.type !== 'string') return null;
  if ('id' in rec && typeof rec.id !== 'number') delete rec.id;
  if ('cmd' in rec && typeof rec.cmd !== 'string') delete rec.cmd;
  return rec as Msg;
}

/** Human readable text of an "err" line: code, parameter and message. */
export function formatErr(msg: Msg): string {
  let text = String(msg.code ?? '?');
  if (msg.param) text += ` (${String(msg.param)})`;
  if (msg.msg) text += `: ${String(msg.msg)}`;
  return text;
}

/** Fields of a response without type, id and cmd. */
export function payload(msg: Msg): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(msg)) {
    if (!(HEADER_FIELDS as readonly string[]).includes(k)) out[k] = v;
  }
  return out;
}

/** Shorthand typed in a terminal: a bare command name (PROTOCOL.md, "Skrót"). */
export function isShorthand(text: string): boolean {
  return /^[a-z0-9_]+$/.test(text.trim());
}
