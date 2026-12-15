/**
 * Calibration and service (ROADMAP A5): parsing cal_get / cal_rtia from the
 * recorded simdev session, the report, texts, and expected restarts.
 */
import { describe, expect, it, vi } from 'vitest';
import { parseCsv } from '../src/files/csv';
import { setLang, t } from '../src/i18n';
import { LogModel } from '../src/log';
import { calReportCsv, calRows, calState, hexAddr, REPORT_COLUMNS } from '../src/service/calibration';
import { Session } from '../src/session';
import { calStateText, fmtRange } from '../src/ui/servicePanel';
import { FakeTransport, flush } from './fakeTransport';
import { replay } from './replay';

describe('RTIA calibration data', async () => {
  const r = await replay('cal');
  const [get0, run, get1, runOne, , , get2] = r.results;

  it('reads cal_get without a stored calibration', () => {
    const s = calState(get0!.ack!);
    expect(s).toEqual({ source: 'none', reason: 'empty', n: 26, n_cal: 0, chipid: 0 });
    const rows = calRows(get0!.lines);
    expect(rows).toHaveLength(26);
    expect(rows.every((x) => x.cal_ohm === null && x.dev_pct === null)).toBe(true);
    // Only the 200 range carries low_accuracy (PROTOCOL.md, D-079).
    expect(rows.filter((x) => x.low_accuracy).map((x) => x.rtia_ohm)).toEqual([200]);
    // Ranges come from the device in ascending order.
    expect(rows.map((x) => x.rtia_ohm)).toEqual([...rows.map((x) => x.rtia_ohm)].sort((a, b) => a - b));
  });

  it('reads the cal_rtia result and the stored calibration after it', () => {
    const rows = calRows(run!.lines);
    expect(rows).toHaveLength(26);
    expect(rows.every((x) => x.ok === true)).toBe(true);
    for (const x of rows) expect(x.dev_pct!).toBeCloseTo(((x.cal_ohm! - x.nom_ohm) / x.nom_ohm) * 100, 1);
    expect(run!.long!.done!.saved).toBe(true);
    expect(calState(get1!.ack!).source).toBe('flash');
    const after = calRows(get1!.lines);
    // cal_get has no dev_pct: computed from cal and nominal.
    expect(after.every((x) => x.dev_pct !== null)).toBe(true);
    // Measurements use RLOAD 10 Ω, so the firmware adds 90 Ω to the measured value (PROTOCOL.md, D-043).
    for (const x of after) expect(x.eff_ohm! - x.cal_ohm!).toBeCloseTo(90, 3);
    expect(calRows(runOne!.lines).map((x) => x.rtia_ohm)).toEqual([10000]);
    expect(calState(get2!.ack!).source).toBe('none');
  });

  it('writes a report that reads back as CSV', () => {
    const rows = calRows(run!.lines);
    const text = calReportCsv([['command', 'cal_rtia'], ['info.serial', 'E6614103E7452D2F']], rows);
    expect(text).toContain(`\n${REPORT_COLUMNS.join(',')}\n`);
    const lines = text.trim().split('\n').filter((l) => !l.startsWith('#'));
    expect(lines).toHaveLength(27);
    expect(lines[2]).toMatch(/^1000,1000,999\.503,,-0\.05,1,0,$/);
    expect(() => parseCsv(text)).toThrow(); // not a measurement: no technique
  });
});

describe('service texts', () => {
  // setLang touches the page and localStorage; the tests run without a browser.
  vi.stubGlobal('document', { documentElement: {} });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  it('formats ranges, addresses and calibration state', () => {
    setLang('en');
    expect(fmtRange(200)).toBe('200 Ω');
    expect(fmtRange(10000)).toBe('10 kΩ');
    expect(fmtRange(512000)).toBe('512 kΩ');
    expect(hexAddr(60)).toBe('0x3C');
    expect(hexAddr(8)).toBe('0x08');
    expect(calStateText({ source: 'flash', reason: '', n: 26, n_cal: 26, chipid: 21762 })).toBe('In use: stored calibration (26 of 26 ranges).');
    expect(calStateText({ source: 'none', reason: 'crc', n: 26, n_cal: 0, chipid: 0 })).toMatch(/damaged/);
    expect(calStateText({ source: 'none', reason: 'new_reason', n: 26, n_cal: 0, chipid: 0 })).toMatch(/new_reason/);
    setLang('pl');
    expect(calStateText({ source: 'none', reason: 'empty', n: 26, n_cal: 0, chipid: 0 })).toBe('W użyciu: nominalne wartości RTIA (brak zapisanej kalibracji).');
    setLang('en');
  });
});

describe('session around restarts', () => {
  async function connected(): Promise<{ s: Session; tr: FakeTransport; log: LogModel }> {
    const log = new LogModel();
    const s = new Session(log);
    const tr = new FakeTransport();
    const p = s.connect(tr);
    await flush();
    tr.feed({ type: 'ack', id: 1, cmd: 'info', fw: '0.1.0', proto: 1, sim: true });
    // A SIM device is asked for its status (the dummy cell) right after info.
    await flush();
    expect(tr.lastSent()).toMatchObject({ cmd: 'status' });
    tr.feed({ type: 'ack', id: 2, cmd: 'status', state: 'idle', sim: true, sim_cell: 'r10k' });
    await p;
    expect(s.simCell).toBe('r10k');
    return { s, tr, log };
  }

  it('an expected restart is not reported as a lost connection', async () => {
    const { s, tr, log } = await connected();
    s.restarting = 'bootsel';
    tr.drop();
    await flush();
    expect(s.state).toBe('disconnected');
    const last = log.all().at(-1)!;
    expect(last.dir).toBe('info');
    expect(last.text).toBe(t('svc.bootselGone'));
    expect(s.restarting).toBeNull();
  });

  it('an unexpected drop is an error', async () => {
    const { tr, log } = await connected();
    tr.drop();
    await flush();
    expect(log.all().at(-1)!.dir).toBe('error');
  });

  it('remembers the calibration warning after hello and the SIM cell', async () => {
    const { s, tr } = await connected();
    tr.feed({ type: 'log', level: 'warn', msg: 'RTIA calibration record not used, nominal values in use', reason: 'crc' });
    tr.feed({ type: 'ack', id: 9, cmd: 'sim_cell', cell: 'randles' });
    await flush();
    expect(s.calWarning).toBe('crc');
    expect(s.simCell).toBe('randles');
  });
});
