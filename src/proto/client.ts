/**
 * Talking to the device: commands with ids, a send queue, answers, long
 * commands (selftest, measurements, calibration), timeouts and abort.
 *
 * Behaviour follows tools/potctl/device.py in ad5940_firmware (DECISIONS
 * D-067 there, A-005 here):
 *  - every command gets a new id; lines with an unknown id are only shown;
 *  - one command at a time waits for its ack/err, the next one is sent after
 *    it (the queue); `abort` skips the queue and is always sent at once;
 *  - "hello" after the first answer means that the device restarted;
 *  - a measurement must end within duration_ms × 1.2 + 10 s after its ack,
 *    otherwise the client sends abort itself.
 */
import { encodeCmd, formatErr, LONG_COMMANDS, parseLine, TECHNIQUES, type Msg, type Params } from './protocol';
import type { Transport } from './transport';

/** Time for an ack or err (ad5940_firmware DECISIONS D-067). */
export const ACK_TIMEOUT_MS = 5_000;
/** selftest takes up to about 2 s on the board (PROTOCOL.md); margin as in potctl (D-067). */
export const SELFTEST_TIMEOUT_MS = 30_000;
/** cal_rtia takes under 1 s, plus up to 0.4 s of flash erase (PROTOCOL.md, "Kalibracja RTIA"). */
export const CAL_TIMEOUT_MS = 30_000;
/** A measurement must end within duration_ms from its ack plus this margin (D-067). */
export const MEAS_TIMEOUT_REL = 0.2;
export const MEAS_TIMEOUT_ABS_MS = 10_000;
/** Wait for the end of an aborted measurement and the ack of abort (D-067). */
export const ABORT_TIMEOUT_MS = 5_000;

export type Outcome = 'ok' | 'aborted' | 'error' | 'timeout' | 'lost' | 'restarted';

export class DeviceError extends Error {
  /** The device's err line, when the device rejected the command. */
  readonly reply: Msg | undefined;
  constructor(message: string, reply?: Msg) {
    super(message);
    this.name = 'DeviceError';
    this.reply = reply;
  }
  get code(): string | undefined {
    return this.reply ? String(this.reply.code ?? '') : undefined;
  }
}
export class DeviceTimeout extends DeviceError {
  constructor(message: string) {
    super(message);
    this.name = 'DeviceTimeout';
  }
}
export class ConnectionLost extends DeviceError {
  constructor(message: string) {
    super(message);
    this.name = 'ConnectionLost';
  }
}

/** What happened to one long command (selftest, measurement, calibration). */
export interface LongResult {
  cmd: string;
  params: Params;
  id: number;
  ack: Msg;
  /** Data lines other than "pt" (st, cal, unknown types). Points go only to onLine. */
  lines: Msg[];
  done: Msg | null;
  nPoints: number;
  outcome: Outcome;
  message: string;
}

export interface LongHandlers {
  /** Called once with the ack (the plan of a measurement). */
  onAck?: (ack: Msg) => void;
  /** Every data line of this command after the ack (pt, st, cal ...), not the done. */
  onLine?: (msg: Msg) => void;
}

export interface RequestOptions {
  timeoutMs?: number;
}

export interface ClientListener {
  /** Every line sent to the device. */
  tx?(line: string): void;
  /** Every line from the device, with its parse (null: not a protocol object). */
  rx?(line: string, msg: Msg | null): void;
  /** "hello"; restarted is true when it came after an answer (device restart). */
  hello?(msg: Msg, restarted: boolean): void;
  /** "log" lines from the device. */
  log?(msg: Msg): void;
  /** The connection closed. */
  close?(reason: string): void;
}

interface Pending {
  id: number;
  cmd: string;
  params: Params;
  long: boolean;
  phase: 'queued' | 'ack' | 'data' | 'aborting' | 'finished';
  ackTimeoutMs: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  handlers: LongHandlers;
  result: LongResult | undefined;
  resolveAck: (msg: Msg) => void;
  reject: (err: Error) => void;
  resolveLong: (res: LongResult) => void;
}

/** Deadline for "done" after the ack of a measurement: planned time plus a margin (D-067). */
export function measureTimeoutMs(ack: Msg): number {
  const d = Number(ack.duration_ms);
  const duration = Number.isFinite(d) && d > 0 ? d : 0;
  return duration * (1 + MEAS_TIMEOUT_REL) + MEAS_TIMEOUT_ABS_MS;
}

function dataTimeoutMs(cmd: string, ack: Msg): number {
  if (cmd === 'selftest') return SELFTEST_TIMEOUT_MS;
  if (cmd === 'cal_get' || cmd === 'cal_rtia') return CAL_TIMEOUT_MS;
  return measureTimeoutMs(ack);
}

export class DeviceClient {
  private nextId = 1;
  private readonly queue: Pending[] = [];
  /** The command sent last that still waits for its ack/err (at most one, besides abort). */
  private waiting: Pending | null = null;
  private readonly active = new Map<number, Pending>();
  private readonly listeners = new Set<ClientListener>();
  private answered = false;
  private closed = false;
  /** Last "hello" seen. */
  hello: Msg | null = null;
  /** True once a "hello" came after an answer. */
  restarted = false;

  constructor(private readonly transport: Transport) {}

  get name(): string {
    return this.transport.name;
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  addListener(l: ClientListener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  async open(): Promise<void> {
    await this.transport.open({
      onLine: (line) => this.handleLine(line),
      onClose: (reason) => this.handleClose(reason),
    });
  }

  async close(): Promise<void> {
    // The firmware aborts a running measurement when the port closes (PROTOCOL.md, D-046).
    await this.transport.close();
    this.handleClose('closed');
  }

  /** Long commands currently running (ack received, done not yet). */
  get running(): { id: number; cmd: string }[] {
    return [...this.active.values()].filter((p) => p.long && p.phase !== 'ack' && p.phase !== 'queued').map((p) => ({ id: p.id, cmd: p.cmd }));
  }

  /** Send a short command and return its ack. Rejects with DeviceError for its err. */
  request(cmd: string, params: Params = {}, opts: RequestOptions = {}): Promise<Msg> {
    return new Promise<Msg>((resolveAck, reject) => {
      this.enqueue(this.newPending(cmd, params, false, opts.timeoutMs ?? ACK_TIMEOUT_MS, {}, resolveAck, reject, () => {}));
    });
  }

  /**
   * Run a long command. Rejects when the command did not start (err, no ack,
   * connection lost before the ack). After the ack it always resolves, with
   * the outcome in the result.
   */
  runLong(cmd: string, params: Params = {}, handlers: LongHandlers = {}): Promise<LongResult> {
    return new Promise<LongResult>((resolveLong, reject) => {
      this.enqueue(this.newPending(cmd, params, true, ACK_TIMEOUT_MS, handlers, () => {}, reject, resolveLong));
    });
  }

  /**
   * Abort: always sent at once, ahead of the queue (PROTOCOL.md: works always).
   * Commands still in the queue are dropped. Points and the done of a running
   * measurement come before the ack of abort and end it with "aborted".
   */
  abort(): Promise<Msg> {
    for (const p of this.queue.splice(0)) {
      p.phase = 'finished';
      p.reject(new DeviceError(`'${p.cmd}' cancelled by abort`));
    }
    return new Promise<Msg>((resolveAck, reject) => {
      const p = this.newPending('abort', {}, false, ABORT_TIMEOUT_MS, {}, resolveAck, reject, () => {});
      this.transmit(p);
    });
  }

  /** Send a line typed by the user as it is (console). Answers are only shown. */
  async sendRaw(line: string): Promise<void> {
    if (this.closed) throw new ConnectionLost('not connected');
    this.emit('tx', line);
    await this.transport.writeLine(line);
  }

  // ---- internals -------------------------------------------------------

  private newPending(
    cmd: string,
    params: Params,
    long: boolean,
    ackTimeoutMs: number,
    handlers: LongHandlers,
    resolveAck: (m: Msg) => void,
    reject: (e: Error) => void,
    resolveLong: (r: LongResult) => void,
  ): Pending {
    return { id: this.nextId++, cmd, params, long, phase: 'queued', ackTimeoutMs, timer: undefined, handlers, result: undefined, resolveAck, reject, resolveLong };
  }

  private enqueue(p: Pending): void {
    if (this.closed) {
      p.reject(new ConnectionLost('not connected'));
      return;
    }
    this.queue.push(p);
    this.pump();
  }

  private pump(): void {
    while (!this.waiting && this.queue.length > 0 && !this.closed) {
      const p = this.queue.shift()!;
      this.waiting = p;
      this.transmit(p);
    }
  }

  private transmit(p: Pending): void {
    if (this.closed) {
      p.reject(new ConnectionLost('not connected'));
      return;
    }
    let line: string;
    try {
      line = encodeCmd(p.cmd, p.id, p.params);
    } catch (e) {
      this.settleAckWait(p);
      p.reject(e as Error);
      return;
    }
    p.phase = 'ack';
    this.active.set(p.id, p);
    p.timer = setTimeout(() => this.onAckTimeout(p), p.ackTimeoutMs);
    this.emit('tx', line);
    this.transport.writeLine(line).catch((e: unknown) => {
      if (p.phase !== 'ack') return;
      this.finishShort(p);
      p.reject(new ConnectionLost(`write failed: ${String((e as Error)?.message ?? e)}`));
    });
  }

  /** p no longer waits for its ack: let the next queued command go. */
  private settleAckWait(p: Pending): void {
    if (this.waiting === p) {
      this.waiting = null;
      queueMicrotask(() => this.pump());
    }
  }

  private finishShort(p: Pending): void {
    clearTimeout(p.timer);
    p.phase = 'finished';
    this.active.delete(p.id);
    this.settleAckWait(p);
  }

  private onAckTimeout(p: Pending): void {
    if (p.phase !== 'ack') return;
    this.finishShort(p);
    p.reject(new DeviceTimeout(`no answer to '${p.cmd}' within ${(p.ackTimeoutMs / 1000).toFixed(1)} s`));
    if (p.long && (TECHNIQUES as readonly string[]).includes(p.cmd)) {
      // The measurement may have started without its ack reaching us: stop it.
      this.abort().catch(() => {});
    }
  }

  private handleLine(line: string): void {
    const msg = parseLine(line);
    this.emit('rx', line, msg);
    if (!msg) return;
    switch (msg.type) {
      case 'hello': {
        const restarted = this.answered;
        this.hello = msg;
        if (restarted) {
          this.restarted = true;
          this.failAll('restarted', 'the device restarted');
        }
        this.emit('hello', msg, restarted);
        return;
      }
      case 'log':
        this.emit('log', msg);
        break;
      case 'ack':
      case 'err':
        this.answered = true;
        break;
    }
    if (typeof msg.id !== 'number') return;
    const p = this.active.get(msg.id);
    if (p) this.dispatch(p, msg);
  }

  private dispatch(p: Pending, msg: Msg): void {
    if (p.phase === 'ack') {
      if (msg.type === 'err') {
        this.finishShort(p);
        p.reject(new DeviceError(`device rejected '${p.cmd}': ${formatErr(msg)}`, msg));
      } else if (msg.type === 'ack') {
        if (!p.long) {
          this.finishShort(p);
          p.resolveAck(msg);
          return;
        }
        clearTimeout(p.timer);
        this.settleAckWait(p);
        p.phase = 'data';
        p.result = { cmd: p.cmd, params: p.params, id: p.id, ack: msg, lines: [], done: null, nPoints: 0, outcome: 'ok', message: '' };
        p.timer = setTimeout(() => this.onDataTimeout(p), dataTimeoutMs(p.cmd, msg));
        p.handlers.onAck?.(msg);
      }
      return;
    }
    if ((p.phase === 'data' || p.phase === 'aborting') && p.result) {
      const res = p.result;
      if (msg.type === 'done') {
        res.done = msg;
        if (res.outcome !== 'timeout') {
          const status = msg.status;
          res.outcome = status === 'ok' || status === 'aborted' ? status : 'error';
          res.message = msg.msg ? String(msg.msg) : '';
        }
        this.finishLong(p);
        return;
      }
      if (msg.type === 'pt') res.nPoints++;
      else if (msg.type !== 'ack' && msg.type !== 'err') res.lines.push(msg);
      p.handlers.onLine?.(msg);
    }
  }

  private onDataTimeout(p: Pending): void {
    if (p.phase !== 'data' || !p.result) return;
    p.result.outcome = 'timeout';
    p.result.message = "no 'done' within the planned time plus margin; abort sent";
    p.phase = 'aborting';
    // Give the device ABORT_TIMEOUT_MS to send its last points and done.
    p.timer = setTimeout(() => this.finishLong(p), ABORT_TIMEOUT_MS);
    this.abort().catch(() => {});
  }

  private finishLong(p: Pending): void {
    clearTimeout(p.timer);
    if (p.phase === 'finished') return;
    p.phase = 'finished';
    this.active.delete(p.id);
    if (p.result) p.resolveLong(p.result);
  }

  private failAll(outcome: Outcome, message: string): void {
    for (const p of this.queue.splice(0)) {
      p.phase = 'finished';
      p.reject(outcome === 'lost' ? new ConnectionLost(message) : new DeviceError(message));
    }
    for (const p of [...this.active.values()]) {
      if (p.result && (p.phase === 'data' || p.phase === 'aborting')) {
        if (p.result.outcome !== 'timeout') {
          p.result.outcome = outcome;
          p.result.message = message;
        }
        this.finishLong(p);
      } else {
        this.finishShort(p);
        p.reject(outcome === 'lost' ? new ConnectionLost(message) : new DeviceError(message));
      }
    }
    this.waiting = null;
  }

  private handleClose(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.failAll('lost', `connection lost (${reason})`);
    this.emit('close', reason);
  }

  private emit<K extends keyof ClientListener>(kind: K, ...args: Parameters<NonNullable<ClientListener[K]>>): void {
    for (const l of this.listeners) {
      const fn = l[kind] as ((...a: unknown[]) => void) | undefined;
      try {
        fn?.apply(l, args);
      } catch (e) {
        console.error('listener failed', e);
      }
    }
  }
}

/** True for commands answered by ack, data lines and done. */
export function isLongCommand(cmd: string): boolean {
  return LONG_COMMANDS.includes(cmd);
}
