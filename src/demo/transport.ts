/**
 * Transport to the built-in demo device: no hardware, no Web Serial, so it
 * works in every browser. The device clock runs at `speed` times real time;
 * the timestamps in the data stay those of a real measurement.
 */
import type { Transport, TransportSink } from '../proto/transport';
import { DemoDevice, type DemoDeviceOptions } from './device';

/** Longest wait between two polls of the device (ms). */
const POLL_MAX_MS = 50;

export interface DemoTransportOptions extends DemoDeviceOptions {
  /** Device time per real time (1 = real time). */
  speed?: number;
  /** Real clock in ms (tests). */
  now?: () => number;
}

export class DemoTransport implements Transport {
  readonly name = 'DEMO';
  readonly device: DemoDevice;
  private sink: TransportSink | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private t0_ms = 0;
  private dev0_us = 0;
  private speed: number;
  private readonly now: () => number;
  private out: string[] = [];
  private flushQueued = false;

  constructor(opts: DemoTransportOptions = {}) {
    this.device = new DemoDevice(opts);
    this.speed = opts.speed ?? 1;
    this.device.clockSpeed = this.speed;
    this.now = opts.now ?? (() => performance.now());
  }

  /** Device clock in µs. */
  clock(): number {
    return this.dev0_us + (this.now() - this.t0_ms) * 1000 * this.speed;
  }

  /** Change the speed without a jump of the device clock. */
  setSpeed(speed: number): void {
    const c = this.clock();
    this.t0_ms = this.now();
    this.dev0_us = c;
    this.speed = speed;
    this.device.clockSpeed = speed;
    this.schedule();
  }

  get currentSpeed(): number {
    return this.speed;
  }

  async open(sink: TransportSink): Promise<void> {
    this.sink = sink;
    this.t0_ms = this.now();
    this.dev0_us = 0;
    // Lines go out asynchronously, as from a serial port.
    this.device.onLine = (line) => {
      this.out.push(line);
      if (!this.flushQueued) {
        this.flushQueued = true;
        queueMicrotask(() => this.flush());
      }
    };
    this.device.onClose = (reason) => {
      this.flush();
      this.shutdown(reason);
    };
    this.device.open(this.clock());
  }

  async writeLine(line: string): Promise<void> {
    if (!this.sink) throw new Error('not open');
    this.device.input(line, this.clock());
    this.schedule();
  }

  async close(): Promise<void> {
    this.device.close();
    this.shutdown(null);
  }

  private flush(): void {
    this.flushQueued = false;
    const lines = this.out;
    this.out = [];
    for (const l of lines) this.sink?.onLine(l);
  }

  private shutdown(reason: string | null): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const s = this.sink;
    this.sink = null;
    if (s && reason !== null) s.onClose(reason);
  }

  /** Poll the device when its next line is due (at most POLL_MAX_MS apart while it runs). */
  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.sink) return;
    const due = this.device.nextDue();
    if (due === null) return;
    const wait_ms = Math.min(POLL_MAX_MS, Math.max(0, (due - this.clock()) / 1000 / this.speed));
    this.timer = setTimeout(() => {
      this.device.poll(this.clock());
      this.schedule();
    }, wait_ms);
  }
}
