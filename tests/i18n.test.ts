import { describe, expect, it } from 'vitest';
import { DICTS, format } from '../src/i18n';

describe('i18n', () => {
  it('has the same keys in English and Polish', () => {
    expect(Object.keys(DICTS.pl).sort()).toEqual(Object.keys(DICTS.en).sort());
  });

  it('uses the same placeholders in both languages', () => {
    const vars = (s: string): string[] => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(DICTS.en) as (keyof typeof DICTS.en)[]) {
      expect(vars(DICTS.pl[key]), key).toEqual(vars(DICTS.en[key]));
    }
  });

  it('fills placeholders and leaves unknown ones', () => {
    expect(format('{a} and {b}', { a: 1 })).toBe('1 and {b}');
  });
});
