import { describe, expect, it } from 'vitest';
import { formatEntry, LogModel } from '../src/log';

describe('LogModel', () => {
  it('hides points unless asked and counts them', () => {
    const m = new LogModel();
    m.add('rx', '{"type":"pt"}', true);
    m.add('rx', '{"type":"done"}');
    expect(m.all().length).toBe(1);
    expect(m.hiddenPoints).toBe(1);
    m.showPoints = true;
    m.add('rx', '{"type":"pt"}', true);
    expect(m.all().length).toBe(2);
  });

  it('keeps at most maxEntries', () => {
    const m = new LogModel(3);
    for (let i = 0; i < 5; i++) m.add('tx', String(i));
    expect(m.all().map((e) => e.text)).toEqual(['2', '3', '4']);
  });

  it('formats entries for saving', () => {
    const e = new LogModel().add('tx', 'info', false, new Date(2026, 11, 14, 9, 5, 3, 7))!;
    expect(formatEntry(e)).toBe('09:05:03.007 >> info');
  });
});
