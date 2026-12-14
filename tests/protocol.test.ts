import { describe, expect, it } from 'vitest';
import { EncodeError, encodeCmd, formatErr, isShorthand, MAX_CMD_LINE_BYTES, parseLine, payload } from '../src/proto/protocol';

describe('encodeCmd', () => {
  it('puts type, id and cmd first, then the parameters', () => {
    expect(encodeCmd('led', 7, { mode: 'blink' })).toBe('{"type":"cmd","id":7,"cmd":"led","mode":"blink"}');
    expect(encodeCmd('info', null)).toBe('{"type":"cmd","cmd":"info"}');
  });

  it('allows a list of numbers (ca)', () => {
    expect(encodeCmd('ca', 1, { E_mV: [100, -100], t_ms: [1000, 1000], dt_ms: 10 })).toContain('"E_mV":[100,-100]');
  });

  it('rejects what the firmware would reject', () => {
    expect(() => encodeCmd('cv', 1, { E_start_mV: Number.NaN })).toThrow(EncodeError);
    expect(() => encodeCmd('cv', 1, { E_start_mV: Infinity })).toThrow(EncodeError);
    expect(() => encodeCmd('cv', 1, { id: 3 })).toThrow(/reserved/);
    expect(() => encodeCmd('ca', 1, { E_mV: new Array(17).fill(0) as number[] })).toThrow(/16/);
    expect(() => encodeCmd('Bad-Name', 1)).toThrow(EncodeError);
    expect(() => encodeCmd('x', -1)).toThrow(EncodeError);
    const many: Record<string, number> = {};
    for (let i = 0; i < 14; i++) many[`p${i}`] = i;
    expect(() => encodeCmd('x', 1, many)).toThrow(/fields/);
  });

  it('enforces the 255-byte line limit in UTF-8 bytes', () => {
    const base = encodeCmd('x', 1, { s: '' }).length;
    const ok = 'a'.repeat(MAX_CMD_LINE_BYTES - base);
    expect(encodeCmd('x', 1, { s: ok }).length).toBe(MAX_CMD_LINE_BYTES);
    expect(() => encodeCmd('x', 1, { s: ok + 'a' })).toThrow(/255/);
    // "µ" is 2 bytes in UTF-8.
    expect(() => encodeCmd('x', 1, { s: 'a'.repeat(MAX_CMD_LINE_BYTES - base - 1) + 'µ' })).toThrow(/255/);
  });
});

describe('parseLine', () => {
  it('parses protocol objects and keeps unknown fields', () => {
    const m = parseLine('{"type":"pt","id":12,"cmd":"cv","n":0,"E_mV":-199.85,"I_nA":-19913.213,"future":1}');
    expect(m).toMatchObject({ type: 'pt', id: 12, cmd: 'cv', n: 0, future: 1 });
  });

  it('returns null for non-protocol lines', () => {
    expect(parseLine('')).toBeNull();
    expect(parseLine('   ')).toBeNull();
    expect(parseLine('hello world')).toBeNull();
    expect(parseLine('[1,2]')).toBeNull();
    expect(parseLine('{"no_type":1}')).toBeNull();
    expect(parseLine('{"type":5}')).toBeNull();
  });

  it('drops an id that is not a number', () => {
    expect(parseLine('{"type":"ack","id":"7"}')?.id).toBeUndefined();
  });
});

describe('helpers', () => {
  it('formats an err line', () => {
    const m = parseLine('{"type":"err","id":3,"cmd":"led","code":"bad_param","msg":"mode: auto, off, on or blink","param":"mode"}')!;
    expect(formatErr(m)).toBe('bad_param (mode): mode: auto, off, on or blink');
  });

  it('strips the header fields', () => {
    expect(payload({ type: 'ack', id: 1, cmd: 'info', fw: '0.1.0' })).toEqual({ fw: '0.1.0' });
  });

  it('recognises the terminal shorthand', () => {
    expect(isShorthand('info')).toBe(true);
    expect(isShorthand('{"type":"cmd"}')).toBe(false);
  });
});
