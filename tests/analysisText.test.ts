/** The analysis in files and texts (ROADMAP A9): JSON, separate CSV, clipboard; the measurement CSV does not change. */
import { beforeAll, describe, expect, it } from 'vitest';
import { analyseEis, eisOf, fitQuality, readAnalysis } from '../src/analysis/result';
import { failureOf, runTask } from '../src/analysis/worker';
import { impedance, parseCircuit } from '../src/analysis/circuit';
import { fitClipboard, fitCsv, curveCsv, fmtHz, fmtPm, fitLine } from '../src/files/analysisText';
import { measurementCsv, parseCsv } from '../src/files/csv';
import { measurementJson, parseJson } from '../src/files/json';
import { parseMeasurement } from '../src/files/load';
import { Measurement } from '../src/tech/measurement';
import { wrap } from '../src/ui/png';

const APP = { app: { version: '9.9.9', git: 'abc1234' } };

function randles(): Measurement {
  const m = new Measurement('eis', {}, null);
  const c = parseCircuit('R0-p(R1,C1)');
  for (let i = 0; i <= 50; i++) {
    const f = 1e5 * 10 ** (-i / 10);
    const [re, im] = impedance(c, f, [100, 1e4, 1e-7]);
    // A small ripple instead of noise.
    const k = 1 + 0.002 * Math.sin(i * 7);
    m.addPoint({ type: 'pt', n: i, t_us: i * 1e5, f_Hz: f, Zre_ohm: re * k, Zim_ohm: im * k, Zmag_ohm: Math.hypot(re, im) * k, phase_deg: (Math.atan2(im, re) * 180) / Math.PI });
  }
  m.finish(null, 'ok');
  return m;
}

const m = randles();
const plain = measurementCsv(m, APP).join('');
beforeAll(() => m.setAnalysis(analyseEis({ kind: 'eis', cols: m.cols, circuit: 'randles', code: '', range: null })));

describe('analysis in files', () => {
  it('the CSV of the measurement stays as it was (potctl reads it)', () => {
    expect(measurementCsv(m, APP).join('')).toBe(plain);
  });

  it('JSON keeps the analysis', () => {
    const back = parseMeasurement(measurementJson(m, APP), 'x.json');
    expect(back.analysis).toEqual(m.analysis);
    expect(parseJson(measurementJson(randles(), APP)).analysis).toBeNull();
  });

  it('a damaged analysis is dropped, the data still load', () => {
    const doc = JSON.parse(measurementJson(m, APP)) as { analysis: { fit: { code: string; params: { value: unknown }[] }; check: { f: unknown } } };
    for (const hurt of [
      (d: typeof doc): unknown => (d.analysis.fit.code = 'R0-'),
      (d: typeof doc): unknown => (d.analysis.fit.params[0]!.value = '<b>'),
      (d: typeof doc): unknown => d.analysis.fit.params.pop(),
      (d: typeof doc): unknown => (d.analysis.check.f = null),
    ]) {
      const d = structuredClone(doc);
      hurt(d);
      const s = parseJson(JSON.stringify(d));
      expect(s.analysis).toBeNull();
      expect(s.cols.f_Hz!.length).toBe(51);
    }
    expect(readAnalysis(m.analysis, 'cv')).toBeNull();
  });

  it('separate CSV of the values and of the curve; not taken for a measurement', () => {
    const csv = fitCsv(m, eisOf(m.analysis)!, APP);
    const rows = csv.split('\n').filter((l) => l && !l.startsWith('#'));
    expect(rows[0]).toBe('param,element,value,std_err,unit,status');
    expect(rows.slice(1).map((r) => r.split(',')[0])).toEqual(['Rs', 'Rct', 'Cdl']);
    expect(Number(rows[2]!.split(',')[2]) / 1e4).toBeCloseTo(1, 2);
    expect(() => parseCsv(csv)).toThrow();
    const curve = curveCsv(m, eisOf(m.analysis)!, { ...APP, excel: true });
    expect(curve.charCodeAt(0)).toBe(0xfeff);
    const lines = curve.split('\n').filter((l) => l && !/^\ufeff?#/.test(l));
    expect(lines.length).toBe(52);
    expect(lines[1]).toMatch(/^100000;\d+,\d+;/);
    expect(lines[1]!.split(';').length).toBe(9);
  });
});

describe('texts', () => {
  it('value with its error', () => {
    expect(fmtPm(10002.3, 7.1, 'Ω', 'en')).toBe('10.0023 ± 0.0071 kΩ');
    expect(fmtPm(99.98e-9, 0.12e-9, 'F', 'pl')).toBe('99,98 ± 0,12 nF');
    expect(fmtPm(0.853, 0.0061, '', 'en')).toBe('0.8530 ± 0.0061');
    expect(fmtPm(1234, null, 'Ω', 'en')).toBe('1.234 kΩ');
    expect(fmtPm(1000, 1e-9, 'Ω', 'en')).toBe('1.00000 ± < 0.00001 kΩ');
    expect(fmtPm(100, 250, 'Ω', 'en')).toBe('100 ± 250 Ω');
    expect(fmtHz(1.26, 'pl')).toBe('1,3 Hz');
    expect(fmtHz(12589, 'en')).toBe('13 kHz');
  });
  it('clipboard table and the PNG line', () => {
    const text = fitClipboard(m, eisOf(m.analysis)!);
    expect(text).toContain('Rct\t');
    expect(text).toContain('The data are consistent.');
    expect(fitLine(eisOf(m.analysis)!)).toMatch(/^Randles: Rs = .*Ω; Rct = .*kΩ; Cdl = .*nF; mean deviation/);
    expect(fitQuality(eisOf(m.analysis)!)).toBe('good');
  });
  it('wraps long notes', () => {
    expect(wrap('aa bb cc dd', 5, (s) => s.length)).toEqual(['aa bb', 'cc dd']);
  });
});

describe('worker task', () => {
  it('errors become keys for the page', () => {
    const task = { kind: 'eis' as const, cols: m.cols, circuit: 'custom' as const, code: 'R0-Q1', range: null };
    try {
      runTask(task);
      expect.unreachable();
    } catch (e) {
      expect(failureOf(e)).toEqual({ key: 'circuit.element', vars: { at: 'Q1' } });
    }
    try {
      runTask({ ...task, circuit: 'randles', range: { min_Hz: 5e4, max_Hz: null } });
      expect.unreachable();
    } catch (e) {
      expect(failureOf(e)).toMatchObject({ key: 'fewPoints' });
    }
  });
});
