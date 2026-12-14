import { describe, expect, it } from 'vitest';
import { LineSplitter, MAX_RX_LINE_CHARS } from '../src/proto/lines';

function collect(): { lines: string[]; sp: LineSplitter } {
  const lines: string[] = [];
  return { lines, sp: new LineSplitter((l) => lines.push(l)) };
}

describe('LineSplitter', () => {
  it('splits on \\n and keeps the rest', () => {
    const { lines, sp } = collect();
    sp.pushText('{"a":1}\n{"b"');
    expect(lines).toEqual(['{"a":1}']);
    expect(sp.pending).toBe('{"b"');
    sp.pushText(':2}\n');
    expect(lines).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('drops a trailing \\r', () => {
    const { lines, sp } = collect();
    sp.pushText('x\r\ny\n');
    expect(lines).toEqual(['x', 'y']);
  });

  it('keeps a UTF-8 character split between chunks', () => {
    const { lines, sp } = collect();
    const bytes = new TextEncoder().encode('{"u":"µΩ°"}\n');
    sp.push(bytes.slice(0, 7));
    sp.push(bytes.slice(7));
    expect(lines).toEqual(['{"u":"µΩ°"}']);
  });

  it('cuts off endless garbage without a line end', () => {
    const { lines, sp } = collect();
    sp.pushText('x'.repeat(MAX_RX_LINE_CHARS + 1));
    expect(sp.overflows).toBe(1);
    expect(sp.pending).toBe('');
    sp.pushText('ok\n');
    expect(lines).toEqual(['ok']);
  });
});
