/**
 * Demo device: answers protocol v1 like the SIM firmware (ad5940_firmware
 * POT_SIM=1: src/proto/proto.c, src/app/runner.c, src/app/cal.c,
 * src/sim/engine_sim.c), entirely in the browser. Lines in, lines out; time
 * comes from the caller in microseconds, so tests can drive it with a fake
 * clock and the transport with the real one (DemoTransport).
 *
 * Differences from the SIM firmware (DECISIONS A-023): board "demo"; no
 * output queue (lines go out at once); the RTIA calibration takes
 * DEMO_CAL_STEP_us per range; the calibration lives in memory only.
 */
import {
  Cell,
  cellDcNa,
  cellImpedance,
  lpdacQuantize,
  Rng,
  SIM_RNG_SEED,
  type CellMode,
} from './model';
import {
  DEMO_TECHS,
  EIS_LPDAC_SETTLE_us,
  EIS_RCAL_ohm,
  eisCellWaitUs,
  eisDftTimeUs,
  eisFreqHz,
  eisPointHz,
  LP_RTIA,
  ParamError,
  parseTech,
  TECH_KEYS,
  TECH_LP_RTIA_LOW_ACC_OHM,
  techEvents,
  type DemoTech,
  type Plan,
  type TechEvent,
} from './plan';

const f32 = Math.fround;

export const DEMO_FW = '0.1.0';
export const DEMO_GIT = 'demo';
export const DEMO_BOARD = 'demo';
export const DEMO_SERIAL = 'DEMO000000000000';
export const DEMO_PROTO = 1;
/** Time per range of the demo RTIA calibration (the SIM firmware has none). */
export const DEMO_CAL_STEP_us = 60_000;
/** proto.h PROTO_LINE_MAX (with the line end) and the keys of one object (json.h JSON_MAX_KEYS). */
const PROTO_LINE_MAX = 256;
const PROTO_KEYS_MAX = 16;
const JSON_MAX_ARRAY = 16;

// engine_sim.c simulation choices.
const SIM_I_NOISE_rel = f32(0.0002);
const SIM_OCP_NOISE_uV = 50;
const SIM_DFT_COUNTS_per_V = 131072 / 0.9;
const SIM_DFT_FS_counts = 131071;
const SIM_DFT_NOISE_counts = 2;
const SIM_CTIA_F = 31e-12;
const SIM_RTIA_NOISE_rel = f32(0.001);

interface Req {
  id: number | null;
  cmd: string | null;
}

type Fields = Record<string, unknown>;

/**
 * Number with d decimals, as the firmware prints it (jw_float: printf "%.*f",
 * which rounds an exact tie to even, where toFixed rounds it up).
 */
export function fx(v: number, d: number): number {
  const s = v.toFixed(d);
  const full = Math.abs(v).toFixed(Math.min(100, d + 60));
  const rest = full.slice(full.indexOf('.') + 1 + d);
  if (!/^50*$/.test(rest)) return Number(s);
  // Exact tie: keep the even neighbour.
  const scale = 10 ** d;
  const lo = Math.floor(Math.abs(v) * scale);
  const even = lo % 2 === 0 ? lo : lo + 1;
  return Math.sign(v) * Number((even / scale).toFixed(d));
}

/** Running technique (runner.c). */
interface Run {
  rq: Req;
  plan: Plan;
  t0_us: number;
  points: number;
  nOvl: number;
  lateMax_us: number;
  events: Iterator<TimedStep>;
  next: TimedStep | null;
}

/** One due action of a run: a technique event or an EIS DFT. */
type TimedStep = { t_us: number; ev?: TechEvent; dft?: { cell: boolean; k: number } };

interface CalRun {
  rq: Req;
  next: number; // code
  last: number;
  nOk: number;
  due_us: number;
  table: number[]; // rtia100 ohm per code - 1, 0 = nominal
}

export interface DemoDeviceOptions {
  /** Starting dummy cell, default r10k like the SIM firmware. */
  cell?: CellMode;
}

export class DemoDevice {
  /** Device time per real time: late_max_us is reported in real time (the demo clock may run faster). */
  clockSpeed = 1;
  /** A line from the device (without the line end). */
  onLine: (line: string) => void = () => {};
  /** The device closed the connection (reboot). */
  onClose: (reason: string) => void = () => {};

  private readonly rng = new Rng(SIM_RNG_SEED);
  private cellMode: CellMode;
  private led = 'auto';
  private aux = false;
  private bootUs = 0;
  private selftestOverall = 'PASS';
  private calTable: number[] = new Array<number>(LP_RTIA.length).fill(0);
  private calSource: 'none' | 'flash' = 'none';
  private run: Run | null = null;
  private cal: CalRun | null = null;
  private closed = false;
  // backend state (engine_sim.c)
  private cell: Cell;
  private E_mV = 0;
  private tModel_us = 0;
  private I1_nA = 0;
  private ovl1 = false;
  private rcal: { re: number; im: number; ovl: boolean; f: number }[] = [];

  constructor(opts: DemoDeviceOptions = {}) {
    this.cellMode = opts.cell ?? 'r10k';
    this.cell = new Cell(this.cellMode);
    // engine_init(): the self-test runs once at start (it uses the noise generator).
    this.selftestOverall = this.selftest().overall;
  }

  get busy(): boolean {
    return this.run !== null || this.cal !== null;
  }

  get cellName(): CellMode {
    return this.cellMode;
  }

  /** Start: the "hello" line. now_us is the device clock. */
  open(now_us: number): void {
    this.bootUs = now_us;
    this.emit('hello', null, { fw: DEMO_FW, proto: DEMO_PROTO, board: DEMO_BOARD, sim: true, afe: 'sim', reset: 'power_on' });
  }

  /** The port closed: a running measurement is aborted (PROTOCOL.md, D-046). */
  close(): void {
    this.run = null;
    this.cal = null;
    this.closed = true;
  }

  /** One line from the app. */
  input(line: string, now_us: number): void {
    if (this.closed) return;
    this.poll(now_us);
    if (new TextEncoder().encode(line).length > PROTO_LINE_MAX - 1) {
      this.err(null, 'line_too_long', 'max 255 characters');
      return;
    }
    this.handle(line.trim(), now_us);
  }

  /** Advance to now_us: points, done lines, calibration steps. */
  poll(now_us: number): void {
    if (this.run) this.pollRun(now_us);
    if (this.cal) this.pollCal(now_us);
  }

  /** Device time when the next line is due, or null when idle (for the transport's timer). */
  nextDue(): number | null {
    if (this.run?.next) return this.run.t0_us + this.run.next.t_us;
    if (this.cal) return this.cal.due_us;
    return null;
  }

  // ---- output ------------------------------------------------------------

  private emit(type: string, rq: Req | null, fields: Fields): void {
    const o: Fields = { type };
    if (rq?.id !== null && rq?.id !== undefined) o.id = rq.id;
    if (rq?.cmd) o.cmd = rq.cmd;
    Object.assign(o, fields);
    this.onLine(JSON.stringify(o));
  }

  private err(rq: Req | null, code: string, msg: string | null, param: string | null = null): void {
    const f: Fields = { code };
    if (msg !== null) f.msg = msg;
    if (param !== null) f.param = param;
    this.emit('err', rq, f);
  }

  // ---- dispatcher (proto.c proto_handle_line) --------------------------------

  private handle(line: string, now_us: number): void {
    if (!line) return;
    let obj: Fields;
    if (line[0] !== '{') {
      if (!/^[a-z0-9_]{1,32}$/.test(line)) {
        this.err(null, 'bad_json', 'expected a JSON object or a command word');
        return;
      }
      obj = { type: 'cmd', cmd: line };
    } else {
      const parsed = parseFlat(line);
      if (typeof parsed === 'string') {
        this.err(null, 'bad_json', parsed);
        return;
      }
      obj = parsed;
    }
    const rq: Req = { id: null, cmd: null };
    if (obj.id !== undefined) {
      if (typeof obj.id !== 'number' || !Number.isInteger(obj.id) || obj.id < 0) {
        this.err(null, 'bad_request', 'id must be a non-negative integer', 'id');
        return;
      }
      rq.id = obj.id;
    }
    if (obj.type !== 'cmd') {
      this.err(rq, 'bad_request', 'type must be "cmd"', 'type');
      return;
    }
    if (typeof obj.cmd !== 'string') {
      this.err(rq, 'bad_request', 'cmd must be a string', 'cmd');
      return;
    }
    const def = COMMANDS[obj.cmd];
    if (!def) {
      rq.cmd = obj.cmd.slice(0, 32);
      this.err(rq, 'unknown_cmd', null);
      return;
    }
    rq.cmd = obj.cmd;
    const keys = def.keys ?? TECH_KEYS[obj.cmd as DemoTech];
    for (const k of Object.keys(obj)) {
      if (k !== 'type' && k !== 'id' && k !== 'cmd' && !keys.includes(k)) {
        this.err(rq, 'bad_param', 'unknown parameter', k.slice(0, 32));
        return;
      }
    }
    if (!def.whileBusy && this.busy) {
      this.err(rq, 'busy', 'a measurement is running');
      return;
    }
    def.fn(this, rq, obj, now_us);
  }

  // ---- commands --------------------------------------------------------------

  cmdInfo(rq: Req): void {
    this.emit('ack', rq, { fw: DEMO_FW, git: DEMO_GIT, proto: DEMO_PROTO, board: DEMO_BOARD, serial: DEMO_SERIAL, sim: true });
  }

  cmdStatus(rq: Req, now_us: number): void {
    const running = this.cal ? 'cal_rtia' : (this.run?.plan.kind ?? null);
    this.emit('ack', rq, {
      state: this.busy ? 'busy' : 'idle',
      uptime_ms: Math.floor((now_us - this.bootUs) / 1000),
      reset: 'power_on',
      afe: 'sim',
      chipid: 0,
      selftest: this.selftestOverall,
      aux: this.aux,
      led: this.led,
      running,
      sim: true,
      sim_cell: this.cellMode,
    });
  }

  cmdSelftest(rq: Req): void {
    this.emit('ack', rq, {});
    const r = this.selftest();
    for (const it of r.items) this.emit('st', rq, it);
    this.selftestOverall = r.overall;
    this.emit('done', rq, { status: 'ok', overall: r.overall, fail: r.fail, warn: r.warn });
  }

  /** engine_sim.c engine_selftest: nominal values with a little noise. */
  private selftest(): { items: Fields[]; overall: string; fail: number; warn: number } {
    const items: Fields[] = [{ name: 'sim', verdict: 'INFO', value: 1, unit: '', note: 'SIM build: dummy cell model, no AD5941' }];
    const fail = 0; // the SIM values never leave the hard limits
    let warn = 0;
    // [name, unit, value, pass lo, pass hi] (selftest.h ST_* limits, as the SIM firmware reports them)
    const judge = (name: string, unit: string, value: number, lo: number, hi: number): void => {
      const verdict = value >= lo && value <= hi ? 'PASS' : 'WARN';
      if (verdict === 'WARN') warn++;
      items.push({ name, verdict, value: fx(value, 1), unit, lo: fx(lo, 1), hi: fx(hi, 1) });
    };
    judge('avdd', 'mV', f32(3300 + f32(2 * this.rng.gauss())), 3135, 3465);
    judge('dvdd', 'mV', f32(3300 + f32(2 * this.rng.gauss())), 3135, 3465);
    judge('vref_2v5', 'mV', f32(2500 + f32(0.5 * this.rng.gauss())), 2450, 2550);
    judge('temp', 'C', f32(25 + f32(f32(0.3) * this.rng.gauss())), 0, 60);
    judge('rtia_10k', 'ohm', f32(10000 * f32(1 + f32(SIM_RTIA_NOISE_rel * this.rng.gauss()))), 7000, 13000);
    return { items, overall: fail > 0 ? 'FAIL' : warn > 0 ? 'WARN' : 'PASS', fail, warn };
  }

  cmdLed(rq: Req, a: Fields): void {
    const mode = a.mode;
    if (typeof mode !== 'string' || !['auto', 'off', 'on', 'blink'].includes(mode)) {
      this.err(rq, 'bad_param', 'mode: auto, off, on or blink', 'mode');
      return;
    }
    this.led = mode;
    this.emit('ack', rq, { mode });
  }

  cmdAux(rq: Req, a: Fields): void {
    if (typeof a.on !== 'boolean') {
      this.err(rq, 'bad_param', 'on: true or false', 'on');
      return;
    }
    this.aux = a.on;
    this.emit('ack', rq, { on: this.aux });
  }

  cmdI2c(rq: Req): void {
    if (!this.aux) {
      this.err(rq, 'not_available', 'aux_power is off');
      return;
    }
    this.emit('ack', rq, { addrs: [] }); // nothing on the demo J3
  }

  cmdSimCell(rq: Req, a: Fields): void {
    if (a.cell !== 'r10k' && a.cell !== 'randles') {
      this.err(rq, 'bad_param', 'cell must be "r10k" or "randles"', 'cell');
      return;
    }
    this.cellMode = a.cell;
    this.emit('ack', rq, { cell: this.cellMode });
  }

  cmdAbort(rq: Req): void {
    const wasRunning = this.stopAll('aborted');
    this.emit('ack', rq, { was_running: wasRunning });
  }

  cmdReboot(rq: Req, bootsel: boolean): void {
    this.stopAll('aborted');
    this.emit('ack', rq, {});
    this.closed = true;
    queueMicrotask(() => this.onClose(bootsel ? 'demo: BOOTSEL (no drive in the demo)' : 'demo: restarted'));
  }

  cmdWdt(rq: Req, a: Fields): void {
    if (a.hang !== undefined) {
      if (a.hang !== 'afe_start' && a.hang !== 'selftest') {
        this.err(rq, 'bad_param', 'hang: afe_start or selftest', 'hang');
        return;
      }
      this.err(rq, 'not_available', 'SIM build: no AD5941 start-up');
      return;
    }
    this.err(rq, 'not_available', 'demo: no watchdog');
  }

  // ---- calibration (cal.c with the SIM backend) -------------------------------

  cmdCalGet(rq: Req): void {
    const nCal = this.calTable.filter((v) => v > 0).length;
    const ack: Fields = { source: this.calSource };
    if (this.calSource === 'none') ack.reason = 'empty';
    Object.assign(ack, { n: LP_RTIA.length, n_cal: nCal, chipid: 0 });
    this.emit('ack', rq, ack);
    LP_RTIA.forEach((r, i) => {
      const nom = nomOhm(r.ohm);
      const cal = this.calTable[i]!;
      const f: Fields = { rtia_ohm: r.ohm, nom_ohm: fx(nom, 3), cal_ohm: cal > 0 ? fx(cal, 3) : null, eff_ohm: fx(f32((cal > 0 ? cal : nom) + 90), 3) };
      if (r.ohm === TECH_LP_RTIA_LOW_ACC_OHM) f.low_accuracy = true;
      this.emit('cal', rq, f);
    });
    this.emit('done', rq, { status: 'ok', n: LP_RTIA.length });
  }

  cmdCalRtia(rq: Req, a: Fields, now_us: number): void {
    if (a.no_cell !== true) {
      this.err(rq, 'bad_param', 'calibration drives SE0: disconnect the cell from J2, then send "no_cell":true', 'no_cell');
      return;
    }
    let code = 0;
    if (a.rtia_ohm !== undefined) {
      const r = LP_RTIA.find((x) => x.ohm === a.rtia_ohm);
      if (!r) {
        this.err(rq, 'bad_param', 'rtia_ohm must be an LPTIA range, 200 .. 512000 (see cal_get)', 'rtia_ohm');
        return;
      }
      code = r.code;
    }
    this.cal = {
      rq,
      next: code === 0 ? 1 : code,
      last: code === 0 ? LP_RTIA.length : code,
      nOk: 0,
      due_us: now_us + DEMO_CAL_STEP_us,
      table: [...this.calTable],
    };
    this.emit('ack', rq, { n: code === 0 ? LP_RTIA.length : 1 });
  }

  cmdCalClear(rq: Req): void {
    this.calTable.fill(0);
    this.calSource = 'none';
    this.emit('ack', rq, {});
  }

  private pollCal(now_us: number): void {
    const c = this.cal;
    while (c && this.cal === c && now_us >= c.due_us) {
      const code = c.next;
      const ohm = LP_RTIA[code - 1]!.ohm;
      const nom = nomOhm(ohm);
      const measured = f32(nom * f32(1 + f32(SIM_RTIA_NOISE_rel * this.rng.gauss())));
      const dev = f32(f32(f32(measured / nom) - 1) * 100);
      this.emit('cal', c.rq, { rtia_ohm: ohm, nom_ohm: fx(nom, 3), cal_ohm: fx(measured, 3), dev_pct: fx(dev, 2), ok: true });
      // Stored in mOhm (cal.c ohm_to_mohm) and read back as float (use_table).
      c.table[code - 1] = f32(Math.trunc(f32(f32(measured * 1000) + 0.5)) / 1000);
      c.nOk++;
      if (code < c.last) {
        c.next++;
        c.due_us += DEMO_CAL_STEP_us;
        continue;
      }
      this.calTable = c.table;
      this.calSource = 'flash';
      this.cal = null;
      this.emit('done', c.rq, { status: 'ok', n: c.nOk, saved: true });
    }
  }

  // ---- techniques (proto.c cmd_tech, runner.c) --------------------------------

  cmdTech(rq: Req, a: Fields, now_us: number): void {
    const kind = rq.cmd as DemoTech;
    let p: Plan;
    try {
      p = parseTech(kind, a);
    } catch (e) {
      if (e instanceof ParamError) {
        this.err(rq, 'bad_param', e.message, e.param);
        return;
      }
      throw e;
    }
    const ack: Fields = { n_points: p.n_points, duration_ms: Math.ceil(p.duration_us / 1000) };
    if (kind === 'eis') {
      Object.assign(ack, {
        rtia_ohm: p.rtia_ohm,
        I_fs_nA: p.I_fs_nA,
        E_dc_mV: fx(lpdacQuantize(p.E_dc_uV) / 1000, 2),
        E_ac_mV: fx(p.E_ac_uV / 1000, 3),
        we: p.we,
      });
    } else if (kind !== 'ocp') {
      Object.assign(ack, { rtia_ohm: p.rtia_ohm, rf_ohm: p.rf_ohm, I_fs_nA: p.I_fs_nA, cal: this.calTable[p.rtia_code - 1]! > 0 });
      if (p.rtia_ohm === TECH_LP_RTIA_LOW_ACC_OHM) ack.low_accuracy = true;
    }
    if (p.warn !== null) ack.warn = p.warn;
    // sim_start()
    this.cell = new Cell(this.cellMode);
    this.E_mV = 0;
    this.tModel_us = 0;
    this.I1_nA = 0;
    this.ovl1 = false;
    this.rcal = [];
    const events = kind === 'eis' ? eisSteps(p) : wrapEvents(techEvents(p));
    const first = events.next();
    this.run = { rq, plan: p, t0_us: now_us, points: 0, nOvl: 0, lateMax_us: 0, events, next: first.done ? null : first.value };
    this.emit('ack', rq, ack);
    this.pollRun(now_us);
  }

  private stopAll(status: string): boolean {
    let was = false;
    if (this.run) {
      this.finish(status);
      was = true;
    }
    if (this.cal) {
      const c = this.cal;
      this.cal = null;
      this.emit('done', c.rq, { status, n: c.nOk, saved: false });
      was = true;
    }
    return was;
  }

  private finish(status: string): void {
    const r = this.run;
    if (!r) return;
    this.run = null;
    this.E_mV = 0; // sim_stop()
    this.emit('done', r.rq, { status, n: r.points, n_ovl: r.nOvl, late_max_us: r.lateMax_us });
  }

  private pollRun(now_us: number): void {
    const r = this.run;
    while (r && this.run === r && r.next) {
      const due = r.t0_us + r.next.t_us;
      if (now_us < due) return;
      const late = Math.round((now_us - due) / this.clockSpeed);
      if (late > r.lateMax_us) r.lateMax_us = late;
      const step = r.next;
      if (step.ev) this.doEvent(r, step.ev);
      else if (step.dft) this.doDft(r, step.t_us, step.dft.cell, step.dft.k);
      const n = r.events.next();
      r.next = n.done ? null : n.value;
    }
    if (r && this.run === r && !r.next) this.finish('ok');
  }

  /** Advance the model to t_us with the present potential; current at t_us (sim_advance). */
  private advance(t_us: number): number {
    const dt = Math.max(0, t_us - this.tModel_us);
    this.tModel_us += dt;
    let I = this.cell.step(this.E_mV, 0);
    if (dt > 0) I = this.cell.step(this.E_mV, dt);
    return f32(I);
  }

  private doEvent(r: Run, ev: TechEvent): void {
    const p = r.plan;
    if (ev.kind === 'set') {
      this.advance(ev.t_us);
      this.E_mV = f32(lpdacQuantize(ev.E_uV) / 1000);
      return;
    }
    // sim_sample()
    let I = 0;
    let E_meas_uV = 0;
    let ovl = false;
    if (p.kind === 'ocp') {
      E_meas_uV = Math.round(f32(SIM_OCP_NOISE_uV * this.rng.gauss()));
    } else {
      const fs = p.I_fs_nA;
      I = f32(this.advance(ev.t_us) + f32(f32(SIM_I_NOISE_rel * fs) * this.rng.gauss()));
      if (I > fs) {
        I = fs;
        ovl = true;
      } else if (I < -fs) {
        I = -fs;
        ovl = true;
      }
    }
    if (ev.part === 1) {
      this.I1_nA = I;
      this.ovl1 = ovl;
      return;
    }
    const pt: Fields = { n: ev.point, t_us: ev.t_us, E_mV: fx((p.kind === 'ocp' ? E_meas_uV : lpdacQuantize(ev.E_uV)) / 1000, 2) };
    if (ev.part === 2) {
      // DPV: pulse - base. SWV: forward - reverse.
      pt.I_nA = fx(p.kind === 'dpv' ? I - this.I1_nA : this.I1_nA - I, 3);
      pt.I1_nA = fx(this.I1_nA, 3);
      pt.I2_nA = fx(I, 3);
      ovl = ovl || this.ovl1;
    } else if (p.kind !== 'ocp') {
      pt.I_nA = fx(I, 3);
    }
    if (ovl) pt.ovl = true;
    this.point(r, pt, ovl);
  }

  private point(r: Run, pt: Fields, ovl: boolean): void {
    if (ovl) r.nOvl++;
    r.points++;
    this.emit('pt', r.rq, pt);
  }

  /** One DFT on RCAL or the cell (engine_sim.c sim_dft_start), Z when it is the cell. */
  private doDft(r: Run, t_us: number, cell: boolean, k: number): void {
    const p = r.plan;
    const fReq = eisFreqHz(p.f_start_Hz, p.f_end_Hz, p.n_points, k);
    const f = eisPointHz(fReq) ?? fReq;
    let zr = EIS_RCAL_ohm;
    let zi = 0;
    let iDc_A = 0; // RCAL is measured at E = 0 (D-051)
    if (cell) {
      [zr, zi] = cellImpedance(this.cellMode, f);
      zr = f32(zr);
      zi = f32(zi);
      iDc_A = f32(cellDcNa(this.cellMode, this.E_mV)) * 1e-9;
    }
    const amp_V = (Math.SQRT2 * p.E_ac_uV) / 1e6;
    const rtia = p.rtia_ohm;
    // I = V / Z, Zf = RTIA / (1 + j w RTIA CTIA), Vout = -I Zf.
    const den = zr * zr + zi * zi;
    const ir = (amp_V * zr) / den;
    const ii = (-amp_V * zi) / den;
    const w = 2 * Math.PI * f * rtia * SIM_CTIA_F;
    const fr = rtia / (1 + w * w);
    const fi = (-rtia * w) / (1 + w * w);
    const vr = -(ir * fr - ii * fi);
    const vi = -(ir * fi + ii * fr);
    const dft = { re: 0, im: 0, ovl: Math.hypot(vr, vi) + Math.abs(iDc_A) * rtia > 0.9, f };
    const counts = (v: number): number => {
      let c = v * SIM_DFT_COUNTS_per_V + f32(SIM_DFT_NOISE_counts * this.rng.gauss());
      if (c > SIM_DFT_FS_counts || c < -SIM_DFT_FS_counts) {
        dft.ovl = true;
        c = c > 0 ? SIM_DFT_FS_counts : -SIM_DFT_FS_counts;
      }
      return Math.sign(c) * Math.round(Math.abs(c)); // lround
    };
    dft.re = counts(vr);
    dft.im = -counts(vi); // the chip returns -Im
    if (!cell) {
      this.rcal[k] = dft;
      return;
    }
    // runner.c emit_z, eis.c eis_z_from_dft: Z = RCAL a / b with a, b the true DFTs.
    const rc = this.rcal[k] ?? { re: 0, im: 0, ovl: true, f };
    let ovl = rc.ovl || dft.ovl;
    const ar = rc.re;
    const ai = -rc.im;
    const br = dft.re;
    const bi = -dft.im;
    const d = br * br + bi * bi;
    let Zre = 0;
    let Zim = 0;
    if (d === 0) ovl = true;
    else {
      Zre = f32((EIS_RCAL_ohm * (ar * br + ai * bi)) / d);
      Zim = f32((EIS_RCAL_ohm * (ai * br - ar * bi)) / d);
    }
    const pt: Fields = {
      n: k,
      t_us,
      f_Hz: fx(f, 4),
      Zre_ohm: fx(Zre, 3),
      Zim_ohm: fx(Zim, 3),
      Zmag_ohm: fx(Math.hypot(Zre, Zim), 3),
      phase_deg: fx((Math.atan2(Zim, Zre) * 180) / Math.PI, 3),
    };
    if (ovl) pt.ovl = true;
    this.point(r, pt, ovl);
  }
}

/**
 * A flat JSON object as the firmware's parser takes it (src/proto/json.c):
 * numbers, strings, booleans, null and arrays of numbers. The error name
 * (json_err_name) when it is not one.
 */
export function parseFlat(line: string): Fields | string {
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return 'syntax';
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return 'syntax';
  const obj = v as Fields;
  for (const x of Object.values(obj)) {
    if (Array.isArray(x)) {
      if (x.length > JSON_MAX_ARRAY || !x.every((e) => typeof e === 'number')) return 'bad array';
    } else if (typeof x === 'object' && x !== null) return 'nested value';
  }
  if (Object.keys(obj).length > PROTO_KEYS_MAX) return 'too many keys';
  // JSON.parse keeps the last of repeated keys; the firmware refuses them.
  const keys = topLevelKeys(line);
  if (new Set(keys).size !== keys.length) return 'duplicate key';
  return obj;
}

/** Keys of a flat JSON object in the order written (strings followed by ":"). */
function topLevelKeys(line: string): string[] {
  const keys: string[] = [];
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
    else if (c === '"') {
      let j = i + 1;
      while (j < line.length && line[j] !== '"') j += line[j] === '\\' ? 2 : 1;
      const raw = line.slice(i, j + 1);
      i = j;
      if (depth === 1 && /^\s*:/.test(line.slice(j + 1))) keys.push(JSON.parse(raw) as string);
    }
  }
  return keys;
}

/** Nominal RTIA (afe_lp_rtia100_nom_ohm): the 200 ohm range is 110 ohm (D-079). */
function nomOhm(rtia_ohm: number): number {
  return rtia_ohm === TECH_LP_RTIA_LOW_ACC_OHM ? 110 : rtia_ohm;
}

function* wrapEvents(evs: Generator<TechEvent>): Generator<TimedStep> {
  for (const ev of evs) yield { t_us: ev.t_us, ev };
}

/**
 * EIS timeline (runner.c eis_poll), each DFT starting when the one before
 * ends: LPDAC settling, the RCAL sweep, the cell connected at E_dc and its
 * wait, then the cell sweep. A cell point is reported when its DFT ends.
 */
function* eisSteps(p: Plan): Generator<TimedStep> {
  let t = EIS_LPDAC_SETTLE_us;
  for (let k = 0; k < p.n_points; k++) {
    t += eisDftTimeUs(eisFreqHz(p.f_start_Hz, p.f_end_Hz, p.n_points, k));
    yield { t_us: t, dft: { cell: false, k } };
  }
  yield { t_us: t, ev: { kind: 'set', t_us: t, E_uV: p.E_dc_uV } };
  t += eisCellWaitUs(p.E_dc_uV, p.t_equil_us);
  for (let k = 0; k < p.n_points; k++) {
    t += eisDftTimeUs(eisFreqHz(p.f_start_Hz, p.f_end_Hz, p.n_points, k));
    yield { t_us: t, dft: { cell: true, k } };
  }
}

type Handler = (d: DemoDevice, rq: Req, a: Fields, now_us: number) => void;
interface CmdDef {
  fn: Handler;
  keys: readonly string[] | null; // null: technique keys
  whileBusy: boolean;
}

/** proto.c k_cmds. */
const COMMANDS: Record<string, CmdDef> = {
  info: { fn: (d, rq) => d.cmdInfo(rq), keys: [], whileBusy: true },
  status: { fn: (d, rq, _a, now) => d.cmdStatus(rq, now), keys: [], whileBusy: true },
  selftest: { fn: (d, rq) => d.cmdSelftest(rq), keys: [], whileBusy: false },
  led: { fn: (d, rq, a) => d.cmdLed(rq, a), keys: ['mode'], whileBusy: true },
  aux_power: { fn: (d, rq, a) => d.cmdAux(rq, a), keys: ['on'], whileBusy: false },
  i2c_scan: { fn: (d, rq) => d.cmdI2c(rq), keys: [], whileBusy: false },
  abort: { fn: (d, rq) => d.cmdAbort(rq), keys: [], whileBusy: true },
  reboot: { fn: (d, rq) => d.cmdReboot(rq, false), keys: [], whileBusy: true },
  reboot_bootsel: { fn: (d, rq) => d.cmdReboot(rq, true), keys: [], whileBusy: true },
  sim_cell: { fn: (d, rq, a) => d.cmdSimCell(rq, a), keys: ['cell'], whileBusy: false },
  wdt_test: { fn: (d, rq, a) => d.cmdWdt(rq, a), keys: ['hang'], whileBusy: false },
  cal_get: { fn: (d, rq) => d.cmdCalGet(rq), keys: [], whileBusy: false },
  cal_rtia: { fn: (d, rq, a, now) => d.cmdCalRtia(rq, a, now), keys: ['no_cell', 'rtia_ohm'], whileBusy: false },
  cal_clear: { fn: (d, rq) => d.cmdCalClear(rq), keys: [], whileBusy: false },
  ...Object.fromEntries(DEMO_TECHS.map((t) => [t, { fn: ((d, rq, a, now) => d.cmdTech(rq, a, now)) as Handler, keys: null, whileBusy: false }])),
};
