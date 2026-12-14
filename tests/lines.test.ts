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

describe('LineSplitter on recorded sessions', () => {
  it('gives the same lines for any chunking of the byte stream', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const dir = resolve(__dirname, 'fixtures');
    let seed = 12345;
    const rnd = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.session'))) {
      const expected = readFileSync(resolve(dir, f), 'utf8')
        .split('\n')
        .filter((l) => l.startsWith('<< '))
        .map((l) => l.slice(3));
      const bytes = new TextEncoder().encode(expected.map((l) => l + '\n').join(''));
      for (let round = 0; round < 5; round++) {
        const { lines, sp } = collect();
        let i = 0;
        while (i < bytes.length) {
          const n = 1 + rnd(round === 0 ? 3 : 64); // USB full-speed packets are up to 64 bytes
          sp.push(bytes.slice(i, i + n));
          i += n;
        }
        expect(lines, f).toEqual(expected);
      }
    }
  });
});
