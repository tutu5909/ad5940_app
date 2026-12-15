import { describe, expect, it } from 'vitest';
import { fmtNum, fmtValue, nearest, type Candidate } from '../src/ui/hover';

const c = (s: number, i: number, px: number, py: number): Candidate => ({ s, i, px, py });

describe('plot hover read-out', () => {
  it('picks the point nearest to the mouse in both directions', () => {
    // A CV loop: the same E twice; the mouse is near the lower branch.
    const pts = [c(1, 0, 50, 20), c(1, 1, 50, 80), c(1, 2, 60, 50)];
    expect(nearest(pts, 51, 75, 100, 100)?.i).toBe(1);
    expect(nearest(pts, 58, 50, 100, 100)?.i).toBe(2);
  });

  it('looks across series and skips points off the plot area or not finite', () => {
    const pts = [c(1, 0, 10, 10), c(2, 5, 120, 10), c(2, 6, NaN, 12), c(3, 1, 30, 90)];
    expect(nearest(pts, 110, 10, 100, 100)?.s).toBe(1);
    expect(nearest(pts, 28, 88, 100, 100)).toEqual(c(3, 1, 30, 90));
    expect(nearest([], 0, 0, 100, 100)).toBeNull();
  });

  it('formats values with 4 significant digits in the page number format', () => {
    expect(fmtNum(123.456, 'en')).toBe('123.5');
    expect(fmtNum(123.456, 'pl')).toBe('123,5');
    expect(fmtNum(-0.000123456, 'en')).toBe('-0.0001235');
    expect(fmtNum(100000, 'en')).toBe('100,000');
    expect(fmtNum(1000, 'en')).toBe('1000');
    expect(fmtNum(12345.6, 'pl').replace(/\s/g, ' ')).toBe('12 350');
  });

  it('turns an axis label into "name = value unit"', () => {
    expect(fmtValue('E / mV', 250, 'en')).toBe('E = 250 mV');
    expect(fmtValue('I / µA', -1.2346, 'pl')).toBe('I = -1,235 µA');
    expect(fmtValue('|Z| / Ω', 10050, 'en')).toBe('|Z| = 10,050 Ω');
    expect(fmtValue('φ / °', -45.12, 'en')).toBe('φ = -45.12 °');
    expect(fmtValue('Z', 3, 'en')).toBe('Z = 3');
  });
});
