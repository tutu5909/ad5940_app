/** Standards of a calibration line from measurements, and the texts and files of the peaks (ROADMAP A10). */
import { describe, expect, it } from 'vitest';
import { analysePeaks } from '../src/analysis/peakAnalysis';
import { peaksOf } from '../src/analysis/result';
import { measurementCsv, parseCsv } from '../src/files/csv';
import { measurementJson } from '../src/files/json';
import { parseMeasurement } from '../src/files/load';
import { calClipboard, calCsv, equationText, fmtFixed, peakClipboard, peakCsv, peakLines } from '../src/files/peakText';
import { calibrationSet, convert, fromLine, matchPeak } from '../src/tech/calibrationSet';
import { Measurement } from '../src/tech/measurement';

const APP = { app: { version: '9.9.9', git: 'abc1234' } };

/** DPV with one peak at 100 mV, 30 nA per unit of concentration on 5 nA. */
function dpv(c: number | null, unit = 'µM', height = 5 + 30 * (c ?? 0)): Measurement {
  const m = new Measurement('dpv', {}, null);
  m.name = `std ${c}`;
  for (let i = 0, E = -200; E <= 400; i++, E += 5) m.addPoint({ type: 'pt', n: i, t_us: i * 1e5, E_mV: E, I_nA: 300 + 0.4 * E + height * Math.exp(-(((E - 100) / 55) ** 2)), I1_nA: 0, I2_nA: 0 });
  m.finish(null, 'ok');
  m.setAnalysis(analysePeaks({ kind: 'peaks', tech: 'dpv', cols: m.cols, cycle: 0, manual: null, concentration: c === null ? null : { value: c, unit } }));
  return m;
}
const ref = { dir: 1, E_mV: 100 } as const;

describe('calibration set', () => {
  it('converts within molar and within mass units only', () => {
    expect(convert(0.1, 'mM', 'µM')).toBe(100);
    expect(convert(250, 'ng/L', 'µg/L')).toBe(0.25);
    expect(convert(1, 'mM', 'g/L')).toBeNull();
    expect(convert(1, 'ppm', 'mg/L')).toBeNull();
    expect(convert(1, 'ppm', 'ppm')).toBe(1);
  });

  it('takes the standards, converts units and says why a row is left out', () => {
    const ms = [dpv(5), dpv(10), dpv(0.05, 'mM', 5 + 30 * 50), dpv(null), dpv(3, 'mg/L'), dpv(20, 'µM', 0)];
    const s = calibrationSet(ms, ref, 'height', 'µM');
    expect(s.rows.map((r) => [r.x, r.status])).toEqual([[5, 'used'], [10, 'used'], [50, 'used'], [null, 'empty'], [null, 'unit'], [20, 'noPeak']]);
    expect(s.line!.n).toBe(3);
    expect(s.line!.slope).toBeCloseTo(30, 0);
    expect(s.line!.warnings).toContain('levels');
    const x = fromLine(s.line!, 5 + 30 * 25)!;
    expect(Math.abs(x - 25)).toBeLessThan(0.3);
    expect(fromLine(s.line!, -1e6)).toBeNull();
    expect(calibrationSet(ms, null, 'height', 'µM').line).toBeNull();
  });

  it('matches the nearest peak in the same direction within 100 mV', () => {
    const { peaks } = peaksOf(dpv(10).analysis)!;
    expect(matchPeak(peaks, { dir: 1, E_mV: 180 })).toBe(peaks[0]);
    expect(matchPeak(peaks, { dir: 1, E_mV: 250 })).toBeNull();
    expect(matchPeak(peaks, { dir: -1, E_mV: 100 })).toBeNull();
  });

  it('CSV and clipboard hold the line and the formula', () => {
    const s = calibrationSet([1, 5, 10, 20, 50].map((c) => dpv(c)), ref, 'height', 'µM');
    const csv = calCsv('dpv', s, 'height', 'µM', APP, new Date(0));
    expect(csv).toContain('# lod_formula: 3.3 * residual_sd / |slope| (ICH Q2(R1))');
    expect(csv).toContain('# concentration_unit: µM');
    const rows = csv.trim().split('\n').filter((l) => !l.startsWith('#'));
    expect(rows.length).toBe(6);
    expect(rows[1]).toMatch(/^"std 1",1,/);
    expect(calClipboard(s, 'height', false, 'µM')).toContain('3.3·s/|b|');
    expect(equationText(s, 'height', false, 'µM')).toMatch(/^y = [\d.]+·c \+ [\d.]+ {3}\(y: nA, c: µM\)$/);
  });
});

describe('peaks in files', () => {
  const m = dpv(5);
  const a = peaksOf(m.analysis)!;
  it('the CSV of the measurement does not change; JSON keeps peaks and concentration', () => {
    const plain = dpv(5);
    plain.startedAt = m.startedAt;
    plain.finishedAt = m.finishedAt;
    plain.setAnalysis(null);
    expect(measurementCsv(m, APP).join('')).toBe(measurementCsv(plain, APP).join(''));
    expect(parseMeasurement(measurementJson(m, APP), 'x.json').analysis).toEqual(a);
  });
  it('the CSV of the peaks is not taken for a measurement', () => {
    const csv = peakCsv(m, a, APP);
    expect(csv).toContain('# concentration: 5\n');
    expect(csv).toContain('peak,direction,Ep_mV,Ip_nA');
    expect(() => parseCsv(csv)).toThrow();
    expect(peakCsv(m, a, { ...APP, excel: true })).toContain('peak;direction');
  });
  it('texts', () => {
    expect(peakLines(a)[0]).toMatch(/^1: Ep = 100\.0 mV; Ip = 15\d\.\d nA; area = [\d.]+ nA·V$/);
    expect(peakClipboard(m, a).split('\n')[1]).toBe('peak\tdirection\tEp / mV\tIp / nA\tarea / nA·mV\tfrom / mV\tto / mV');
    expect(fmtFixed(-0.04, 1, 'en')).toBe('0.0');
    expect(fmtFixed(-12.34, 1, 'pl').replace('−', '-')).toBe('-12,3');
  });
});
