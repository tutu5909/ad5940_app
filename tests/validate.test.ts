import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { initialValues, TECH_ORDER, TECHS } from '../src/tech/defs';
import { eisPoints, parseList, parseNum, stairPoints, validate, vertices } from '../src/tech/validate';
import type { Technique } from '../src/proto/protocol';

interface Case {
  tech: Technique;
  values: Record<string, string>;
  result: { type: 'ack'; n_points: number; duration_ms: number } | { type: 'err'; code: string; param?: string; msg?: string };
}
const { cases } = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/validation.json'), 'utf8')) as { cases: Case[] };

const FIELD_KEYS = new Set(['v.required', 'v.number', 'v.int', 'v.range', 'v.list', 'v.listLen', 'v.option']);
let fieldOrderDiffs = 0;

describe('validate agrees with the firmware (simdev answers)', () => {
  it('has enough recorded cases', () => {
    expect(cases.length).toBeGreaterThan(400);
  });

  it.each(cases.map((c, i) => [i, c] as const))('case %i', (_i, c) => {
    const v = validate(c.tech, c.values);
    const label = `${c.tech} ${JSON.stringify(c.values)} -> ${JSON.stringify(c.result)}; app: ${JSON.stringify(v.errors)}`;
    if (c.result.type === 'ack') {
      expect(v.ok, label).toBe(true);
      expect(v.nPoints, label).toBe(c.result.n_points);
      if (c.tech !== 'eis') expect(v.durationMs, label).toBe(c.result.duration_ms);
    } else {
      expect(v.ok, label).toBe(false);
      // The firmware stops at its first error, in its own order. The app
      // reports every bad field first, then the rules between fields; when a
      // field is bad on its own, another field's error is a fair answer.
      const params = v.errors.map((e) => e.param);
      const fieldLevel = v.errors.every((e) => FIELD_KEYS.has(e.key));
      if (!(fieldLevel && params.length > 0)) expect(params, label).toContain(c.result.param);
      else if (!params.includes(c.result.param!)) fieldOrderDiffs++;
    }
  });
});

describe('validate agrees with the firmware: summary', () => {
  it('names a different field than the firmware only in a few multi-error cases', () => {
    expect(fieldOrderDiffs).toBeLessThanOrEqual(5);
  });
});

describe('initial form values', () => {
  it.each(TECH_ORDER)('%s: valid as given', (tech) => {
    expect(validate(tech, initialValues(tech)).errors).toEqual([]);
  });

  it('every technique of the protocol has a form', () => {
    expect([...TECH_ORDER].sort()).toEqual(Object.keys(TECHS).sort());
  });
});

describe('parsing typed numbers', () => {
  it('accepts a decimal comma and exponents', () => {
    expect(parseNum('1,5')).toBe(1.5);
    expect(parseNum(' -200 ')).toBe(-200);
    expect(parseNum('1e3')).toBe(1000);
    expect(parseNum('.5')).toBe(0.5);
  });

  it('rejects text that is not a number', () => {
    for (const t of ['', 'abc', '1.2.3', '1e', '--1', 'Infinity', 'NaN', '0x10']) expect(parseNum(t), t).toBeNull();
  });

  it('reads lists with spaces, commas or semicolons', () => {
    expect(parseList('100 -100 0')).toEqual([100, -100, 0]);
    expect(parseList('100, -100, 0')).toEqual([100, -100, 0]);
    expect(parseList('0,5; 1,5')).toEqual([0.5, 1.5]);
    expect(parseList('1 x')).toBeNull();
  });
});

describe('plan helpers', () => {
  it('CV vertices and points', () => {
    const vs = vertices('cv', { E_start_mV: 0, E_v1_mV: 500, E_v2_mV: -500, cycles: 2 });
    expect(vs).toEqual([0, 500000, -500000, 500000, -500000, 0]);
    // PROTOCOL.md example: CV 0 → +500 → −500 → 0, step 10 mV: 201 points (D-070).
    expect(stairPoints(vertices('cv', { E_start_mV: 0, E_v1_mV: 500, E_v2_mV: -500 }), 10000)).toBe(201);
  });

  it('EIS points as in eis.c', () => {
    expect(eisPoints(100000, 1, 2)).toBe(11); // PROTOCOL.md EIS example
    expect(eisPoints(100000, 1, 10)).toBe(51);
    expect(eisPoints(1000, 1000, 10)).toBe(1);
  });

  it('reports an error per bad field', () => {
    const v = validate('lsv', { E_start_mV: '2000', E_end_mV: 'x', E_step_mV: '', rate_mV_s: '100' });
    expect(v.errors.map((e) => [e.param, e.key])).toEqual([
      ['E_start_mV', 'v.range'],
      ['E_end_mV', 'v.number'],
      ['E_step_mV', 'v.required'],
    ]);
  });

  it('sends a single CA step as a number and several as a list', () => {
    expect(validate('ca', { E_mV: '200', t_ms: '1000', dt_ms: '10' }).params).toMatchObject({ E_mV: 200, t_ms: 1000 });
    expect(validate('ca', { E_mV: '200 0', t_ms: '1000 1000', dt_ms: '10' }).params).toMatchObject({ E_mV: [200, 0], t_ms: [1000, 1000] });
  });

  it('leaves empty optional fields out (firmware default)', () => {
    const v = validate('cv', { ...initialValues('cv'), cycles: '', I_max_nA: '' });
    expect(v.params).not.toHaveProperty('cycles');
    expect(v.params).not.toHaveProperty('I_max_nA');
    expect(v.params).not.toHaveProperty('E_end_mV');
  });
});
