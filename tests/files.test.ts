/**
 * Saving and loading measurements (ROADMAP A4): CSV in the potctl layout
 * (firmware D-068), its Excel PL variant, JSON, live recording and thinning.
 * tests/fixtures/potctl/*.csv were written by potctl against simdev.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileFormatError, measurementCsv, metaText, parseCsv } from '../src/files/csv';
import { measurementJson, parseJson } from '../src/files/json';
import { parseMeasurement } from '../src/files/load';
import { LiveRecorder, RECORD_FLUSH_MS, type WritableLike } from '../src/files/record';
import { Library, PALETTE } from '../src/library';
import { fileBase } from '../src/prefs';
import type { Msg } from '../src/proto/protocol';
import { Measurement } from '../src/tech/measurement';
import { replay } from './replay';

const APP = { app: { version: '9.9.9', git: 'abc1234' } };
const potctl = (name: string): string => readFileSync(resolve(__dirname, 'fixtures/potctl', name), 'utf8');
const load = (text: string, file = 'x.csv'): Measurement => parseMeasurement(text, file);
const csv = (m: Measurement, excel = false): string => measurementCsv(m, { ...APP, excel }).join('');

/** NaN-aware equality of columns. */
function sameCols(a: Measurement, b: Measurement): void {
  expect(b.fields).toEqual(a.fields);
  for (const f of a.fields) {
    const x = a.cols[f]!;
    const y = b.cols[f]!;
    expect(y.length, f).toBe(x.length);
    for (let i = 0; i < x.length; i++) {
      if (Number.isNaN(x[i]!)) expect(Number.isNaN(y[i]!), `${f}[${i}]`).toBe(true);
      else expect(y[i], `${f}[${i}]`).toBe(x[i]);
    }
  }
}

/** A finished CV from the recorded simdev session. */
async function recordedCv(): Promise<Measurement> {
  const r = await replay('cv_r10k');
  const cv = r.results.find((x) => x.step.cmd === 'cv')!;
  const m = new Measurement('cv', cv.step.params ?? {}, r.results[0]!.ack ?? null);
  m.setAck(cv.ack!);
  for (const p of cv.lines) m.addPoint(p);
  m.finish(cv.long!);
  return m;
}

describe('potctl CSV files', () => {
  it('reads a CV of potctl with its metadata', () => {
    const m = load(potctl('cv_r10k.csv'), 'cv_r10k.csv');
    expect(m.tech).toBe('cv');
    expect(m.fields).toEqual(['n', 't_us', 'E_mV', 'I_nA', 'ovl']);
    expect(m.length).toBe(61);
    expect(m.params).toEqual({ E_start_mV: 0, E_v1_mV: 300, E_v2_mV: -300, E_step_mV: 20, rate_mV_s: 200 });
    expect(m.ack).toMatchObject({ n_points: 61, duration_ms: 6100, rtia_ohm: 6000, cal: false });
    expect(m.device).toMatchObject({ fw: '0.1.0', serial: 'E6614103E7452D2F', sim: true, proto: 1 });
    expect(m.done).toMatchObject({ status: 'ok', n: 61, n_ovl: 0 });
    expect(m.outcome).toBe('ok');
    expect(m.state).toBe('finished');
    expect(m.name).toBe('cv_r10k');
    expect(m.startedAt.toISOString()).toBe('2026-12-15T09:26:28.000Z');
    expect(m.extra).toEqual([
      ['port', 'exec:simdev --speed 200'],
      ['sim_cell', 'r10k'],
    ]);
    expect(m.cols.t_s![0]).toBeCloseTo(0.1, 9);
    // Dummy cell R1 = 10 kΩ (HARDWARE.md, section 5): I_nA ≈ E_mV × 100.
    for (let i = 0; i < m.length; i++) expect(Math.abs(m.cols.I_nA![i]! - m.cols.E_mV![i]! * 100)).toBeLessThan(500);
  });

  it('reads DPV and EIS files of potctl', () => {
    const d = load(potctl('dpv_r10k.csv'));
    expect(d.fields).toEqual(['n', 't_us', 'E_mV', 'I_nA', 'I1_nA', 'I2_nA', 'ovl']);
    for (let i = 0; i < d.length; i++) expect(d.cols.I_nA![i]).toBeCloseTo(d.cols.I2_nA![i]! - d.cols.I1_nA![i]!, 1);
    const e = load(potctl('eis_randles.csv'));
    expect(e.tech).toBe('eis');
    expect(e.length).toBe(17);
    expect(e.cols.f_Hz![0]).toBeCloseTo(100000, -1);
    expect(e.cols.Zmag_ohm!.every((v) => v > 99 && v < 10200)).toBe(true);
  });

  it('saves a potctl file again without losing anything', () => {
    const a = load(potctl('eis_randles.csv'), 'eis_randles.csv');
    const text = csv(a);
    const b = load(text, 'eis_randles.csv');
    sameCols(a, b);
    expect(b.extra).toEqual(a.extra);
    expect(b.ack).toEqual(a.ack);
    expect(b.device).toEqual(a.device);
    expect(b.done).toEqual(a.done);
    expect(b.params).toEqual(a.params);
    // The same layout as potctl: metadata lines, then the same header.
    expect(text).toMatch(/^# ad5940app_csv: 1\n# app: 9\.9\.9\n# app_git: abc1234\n# command: eis\n/);
    expect(text).toContain('\nn,t_us,f_Hz,Zre_ohm,Zim_ohm,Zmag_ohm,phase_deg,ovl\n');
    expect(text).toContain('\n# sim_cell: randles\n');
  });
});

describe('CSV of the app', () => {
  it('round-trips a recorded measurement', async () => {
    const a = await recordedCv();
    a.name = 'CV, test 1';
    a.note = 'line one\nline two';
    a.extra.push(['sim_cell', 'r10k']);
    const b = load(csv(a), 'cv.csv');
    sameCols(a, b);
    expect(b.length).toBe(81);
    expect(b.name).toBe('CV, test 1');
    expect(b.note).toBe('line one line two');
    expect(b.params).toEqual(a.params);
    expect(b.outcome).toBe('ok');
    expect(b.startedAt.getTime()).toBe(a.startedAt.getTime());
    expect(b.finishedAt!.getTime()).toBe(a.finishedAt!.getTime());
    expect(b.device!.fw).toBe(a.device!.fw);
    expect(b.done!.n).toBe(81);
    expect(b.source).toEqual({ kind: 'file', file: 'cv.csv' });
  });

  it('keeps unknown fields and empty cells', () => {
    const a = new Measurement('ca', { E_mV: [100], t_ms: [1000] }, null);
    a.addPoint({ type: 'pt', n: 0, t_us: 0, E_mV: 100, I_nA: 1.5 });
    a.addPoint({ type: 'pt', n: 1, t_us: 2, E_mV: 100, T_C: 24.5, ovl: true });
    a.finish(null, 'aborted', 'by user');
    const text = csv(a);
    expect(text).toContain('\nn,t_us,E_mV,I_nA,ovl,T_C\n0,0,100,1.5,0,\n1,2,100,,1,24.5\n');
    const b = load(text);
    sameCols(a, b);
    expect(b.outcome).toBe('aborted');
    expect(b.message).toBe('by user');
    expect(b.nOvl).toBe(1);
  });

  it('writes and reads the Excel PL variant', async () => {
    const a = await recordedCv();
    const text = csv(a, true);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('\nn;t_us;E_mV;I_nA;ovl\n');
    expect(text).toMatch(/\n1;\d+;\d+,\d+;/);
    sameCols(a, load(text));
  });

  it('reads CRLF line ends', () => {
    const m = load(potctl('cv_r10k.csv').replace(/\n/g, '\r\n'));
    expect(m.length).toBe(61);
    expect(m.device!.serial).toBe('E6614103E7452D2F');
  });

  it.each([
    ['n,t_us\n0,1\n', 'file.noCommand'],
    ['# command: xyz\nn,t_us\n', 'file.badTech'],
    ['# command: cv\n', 'file.noHeader'],
    ['# command: cv\nn,t_us,E_mV,ovl\n', 'file.noColumn'],
    ['# command: cv\nn,t_us,E_mV,I_nA,ovl\n0,1,2\n', 'file.badRow'],
    ['# command: cv\n# params: [1]\nn,t_us,E_mV,I_nA,ovl\n', 'file.badMeta'],
  ])('rejects a bad file: %j', (text, key) => {
    expect(() => parseCsv(text)).toThrow(FileFormatError);
    try {
      parseCsv(text);
    } catch (e) {
      expect((e as FileFormatError).key).toBe(key);
    }
  });

  it('formats metadata as potctl does', () => {
    expect(metaText('a\nb')).toBe('a b');
    expect(metaText({ E_mV: [1, 2] })).toBe('{"E_mV":[1,2]}');
    expect(metaText(true)).toBe('true');
    expect(metaText(new Date(NaN))).toBe('');
    expect(fileBase('cv', new Date(2026, 11, 11, 12, 0, 5))).toBe('cv_20261211-120005');
  });
});

describe('JSON of the app', () => {
  it('round-trips with NaN as null', async () => {
    const a = await recordedCv();
    a.addPoint({ type: 'pt', n: 81, t_us: 1, E_mV: 0 });
    a.note = 'ąę';
    const text = measurementJson(a, APP);
    const doc = JSON.parse(text) as { data: Record<string, unknown[]>; format: string; app: unknown };
    expect(doc.format).toBe('ad5940app-measurement');
    expect(doc.app).toEqual(APP.app);
    expect(doc.data.I_nA!.at(-1)).toBeNull();
    const b = load(text, 'm.json');
    sameCols(a, b);
    expect(b.note).toBe('ąę');
    expect(b.ack).toEqual(Object.fromEntries(Object.entries(a.ack!).filter(([k]) => !['type', 'id', 'cmd'].includes(k))));
  });

  it('rejects other JSON', () => {
    expect(() => parseJson('{"format":"x"}')).toThrow(FileFormatError);
    expect(() => parseJson('{')).toThrow(FileFormatError);
    expect(() => parseJson('{"format":"ad5940app-measurement","version":2}')).toThrow(/file.version/);
    expect(() => parseJson('{"format":"ad5940app-measurement","version":1,"command":"cv","columns":["t_us","E_mV","I_nA"],"data":{"t_us":[1],"E_mV":[1,2],"I_nA":[1]}}')).toThrow(/file.badLength/);
  });
});

describe('thinning in memory', () => {
  it('keeps every k-th point when full and says so in the file', () => {
    const m = new Measurement('ocp', {}, null, 8);
    for (let n = 0; n < 100; n++) m.addPoint({ type: 'pt', n, t_us: n * 1000, E_mV: n, ovl: n === 51 });
    expect(m.received).toBe(100);
    expect(m.nOvl).toBe(1);
    expect(m.length).toBeLessThan(8);
    expect(m.keepEvery).toBe(16);
    // The kept rows are evenly spaced points 0, k, 2k ...
    expect(m.cols.n).toEqual(m.cols.n!.map((_, i) => i * m.keepEvery));
    expect(m.cols.t_s).toEqual(m.cols.n!.map((n) => n / 1000));
    m.finish(null, 'ok');
    const text = csv(m);
    expect(text).toContain('# points_received: 100\n# keep_every: 16\n');
    const b = load(text);
    expect(b.keepEvery).toBe(16);
    expect(b.received).toBe(100);
  });
});

class FakeFile implements WritableLike {
  chunks: string[] = [];
  closed = false;
  failAt = -1;
  async write(data: string): Promise<void> {
    if (this.chunks.length === this.failAt) throw new Error('disk full');
    this.chunks.push(data);
  }
  async close(): Promise<void> {
    this.closed = true;
  }
}

describe('live recording', () => {
  async function record(file: FakeFile, maxPoints = 1_000_000, excel = false): Promise<{ m: Measurement; rec: LiveRecorder; errors: Error[] }> {
    const r = await replay('cv_r10k');
    const cv = r.results.find((x) => x.step.cmd === 'cv')!;
    let now = 0;
    const errors: Error[] = [];
    const rec = new LiveRecorder(file, 'cv.csv', { ...APP, excel }, () => now, (e) => errors.push(e));
    const m = new Measurement('cv', cv.step.params ?? {}, null, maxPoints);
    m.setAck(cv.ack!);
    rec.start(m);
    for (const p of cv.lines as Msg[]) {
      now += 50;
      m.addPoint(p);
      rec.point(m, p);
    }
    m.finish(cv.long!);
    await rec.finish(m);
    return { m, rec, errors };
  }

  it('writes every point as it comes, the end metadata after the rows', async () => {
    const f = new FakeFile();
    const { m, rec, errors } = await record(f);
    expect(errors).toEqual([]);
    expect(f.closed).toBe(true);
    expect(rec.rows).toBe(81);
    // 81 points 50 ms apart: about one write per RECORD_FLUSH_MS.
    expect(f.chunks.length).toBeGreaterThan((81 * 50) / RECORD_FLUSH_MS - 2);
    const text = f.chunks.join('');
    expect(text.indexOf('# result: ok')).toBeGreaterThan(text.indexOf('\n80,'));
    const b = load(text);
    sameCols(m, b);
    expect(b.done!.n).toBe(81);
    expect(b.ack!.n_points).toBe(81);
  });

  it('keeps all points in the file while the memory thins', async () => {
    const f = new FakeFile();
    const { m } = await record(f, 16, true);
    expect(m.keepEvery).toBeGreaterThan(1);
    const text = f.chunks.join('');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const b = load(text);
    expect(b.length).toBe(81);
    expect(b.keepEvery).toBe(1);
    expect(b.cols.n).toEqual([...Array(81).keys()]);
  });

  it('reports a failed write once and goes on', async () => {
    const f = new FakeFile();
    f.failAt = 2;
    const { rec, errors, m } = await record(f);
    expect(errors.map((e) => e.message)).toEqual(['disk full']);
    expect(rec.error).not.toBeNull();
    expect(m.length).toBe(81);
    expect(f.chunks.length).toBe(2);
  });
});

describe('library of measurements', () => {
  const mk = (tech: 'cv' | 'lsv' | 'eis' | 'ca'): Measurement => {
    const m = new Measurement(tech, {}, null);
    m.finish(null, 'ok');
    return m;
  };

  it('shows one plot kind at a time, each in its own colour', () => {
    let changes = 0;
    const lib = new Library(() => changes++);
    const cv1 = mk('cv');
    const cv2 = mk('cv');
    const lsv = mk('lsv');
    const eis = mk('eis');
    lib.add(cv1);
    lib.add(cv2, 'with');
    lib.add(lsv, 'with');
    expect(lib.shown().map((s) => s.m)).toEqual([cv1, cv2, lsv]);
    expect(new Set(lib.shown().map((s) => s.color)).size).toBe(3);
    expect(lib.colorOf(cv1)).toBe(PALETTE[0]);
    lib.add(eis, 'with');
    expect(lib.shown().map((s) => s.m)).toEqual([eis]);
    lib.setShown(cv2, true);
    expect(lib.shown().map((s) => s.m)).toEqual([cv2]);
    lib.setShown(cv1, true);
    lib.setShown(cv2, false);
    lib.setShown(lsv, true);
    // A freed colour is used again.
    expect(lib.colorOf(lsv)).toBe(PALETTE[0]);
    expect(changes).toBeGreaterThan(5);
  });

  it('a new run is shown alone; a running one cannot be removed', () => {
    const lib = new Library();
    const a = mk('ca');
    lib.add(a);
    const run = new Measurement('ca', {}, null);
    lib.add(run, 'alone');
    expect(lib.shown().map((s) => s.m)).toEqual([run]);
    lib.remove(run);
    lib.clear();
    expect(lib.items).toEqual([run]);
    run.finish(null, 'ok');
    lib.clear();
    expect(lib.items).toEqual([]);
  });
});
