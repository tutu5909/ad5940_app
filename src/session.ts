/**
 * The connection to one device: opens the transport, asks for "info",
 * forwards everything to the communication log and tells the UI about state
 * changes. One Session object lives for the whole page; each connection gets
 * a new DeviceClient.
 */
import { friendlyConn, title, type Friendly } from './friendly';
import { t } from './i18n';
import type { LogModel } from './log';
import { DeviceClient, DeviceError } from './proto/client';
import { formatErr, PROTO_VERSION, type Msg } from './proto/protocol';
import type { Transport } from './proto/transport';
import { Library } from './library';
import type { Measurement } from './tech/measurement';

export type ConnState = 'disconnected' | 'connecting' | 'connected';

export class Session {
  state: ConnState = 'disconnected';
  client: DeviceClient | null = null;
  /** Transport of the present connection (the demo device has its own settings). */
  transport: Transport | null = null;
  info: Msg | null = null;
  status: Msg | null = null;
  /** SIM only: the dummy cell model, when the app has seen it (status, sim_cell ack). */
  simCell: string | null = null;
  /** Set before reboot/reboot_bootsel: the port closing next is expected. */
  restarting: 'reboot' | 'bootsel' | null = null;
  /** Reason of the "calibration record not used" warning after hello (PROTOCOL.md, D-062), or null. */
  calWarning: string | null = null;
  /** Name of the long command running now (selftest, a technique ...), or null. */
  busy: string | null = null;
  /** A run of several measurements (EIS at OCP), or null; Stop cancels it. */
  sequence: { cancelled: boolean } | null = null;
  /** The last measurement started in this page (running or finished). */
  measurement: Measurement | null = null;
  /** All measurements of this page (run here or opened), and which are on the plot. */
  readonly library = new Library(() => this.changed());
  private readonly listeners = new Set<() => void>();
  private readonly frameListeners = new Set<() => void>();
  private readonly noticeListeners = new Set<(f: Friendly) => void>();
  private frameLoop = false;

  constructor(readonly log: LogModel) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  changed(): void {
    for (const fn of this.listeners) fn();
  }

  /** Called once per animation frame while a measurement runs (plots, progress). */
  onFrame(fn: () => void): () => void {
    this.frameListeners.add(fn);
    return () => this.frameListeners.delete(fn);
  }

  startFrames(): void {
    if (this.frameLoop) return;
    this.frameLoop = true;
    const tick = (): void => {
      for (const fn of this.frameListeners) fn();
      if (this.measurement && this.measurement.state !== 'finished') requestAnimationFrame(tick);
      else this.frameLoop = false;
    };
    requestAnimationFrame(tick);
  }

  note(text: string, level: 'info' | 'warn' | 'error' = 'info'): void {
    this.log.add(level, text);
  }

  /** Listen to messages for people (shown as notices on the page). */
  onNotice(fn: (f: Friendly) => void): () => void {
    this.noticeListeners.add(fn);
    return () => this.noticeListeners.delete(fn);
  }

  /** A message for people: on the page, and in the log with its details. */
  notify(f: Friendly, log = true): void {
    if (log) this.note(f.detail ? `${title(f)} (${f.detail})` : title(f), f.level);
    for (const fn of this.noticeListeners) fn(f);
  }

  async connect(transport: Transport): Promise<void> {
    if (this.client) await this.disconnect();
    const client = new DeviceClient(transport);
    this.client = client;
    this.transport = transport;
    this.info = null;
    this.status = null;
    this.simCell = null;
    this.restarting = null;
    this.calWarning = null;
    this.busy = null;
    this.state = 'connecting';
    this.changed();
    client.addListener({
      tx: (line) => this.log.add('tx', line),
      rx: (line, msg) => {
        this.log.add(msg?.type === 'err' ? 'warn' : 'rx', line, msg?.type === 'pt');
        if (typeof msg?.sim_cell === 'string') this.simCell = msg.sim_cell;
        if (msg?.type === 'ack' && msg.cmd === 'sim_cell' && typeof msg.cell === 'string') this.simCell = msg.cell;
      },
      hello: (_msg, restarted) => {
        if (restarted) {
          this.note(t('conn.restarted'), 'warn');
          if (!this.measurement?.running) this.notify({ id: 'run.restarted', level: 'warn', vars: {} }, false);
          this.busy = null;
          this.changed();
        }
      },
      log: (msg) => {
        // "RTIA calibration record not used, nominal values in use" comes with a reason (PROTOCOL.md).
        if (typeof msg.reason === 'string' && /calibration/i.test(String(msg.msg ?? ''))) this.calWarning = msg.reason;
        if (msg.level === 'warn' || msg.level === 'error') this.changed();
      },
      close: (reason) => {
        if (this.client !== client) return;
        if (this.restarting) this.note(t(this.restarting === 'bootsel' ? 'svc.bootselGone' : 'svc.rebootGone'));
        else if (reason !== 'closed') {
          this.note(t('conn.lost', { reason }), 'error');
          this.notify(friendlyConn('lost', {}, reason), false);
        }
        this.restarting = null;
        this.client = null;
        this.transport = null;
        this.state = 'disconnected';
        this.busy = null;
        this.changed();
      },
    });
    try {
      await client.open();
      this.note(`${transport.name}`);
      this.info = await client.request('info');
    } catch (e) {
      if (e instanceof DeviceError && !e.reply) {
        this.note(t('conn.noAnswer'), 'error');
        this.notify(friendlyConn('noAnswer'), false);
      } else {
        this.note(errText(e), 'error');
        this.notify(friendlyConn('noAnswer', {}, errText(e)), false);
      }
      await client.close().catch(() => {});
      if (this.client === client) {
        this.client = null;
        this.transport = null;
        this.state = 'disconnected';
        this.changed();
      }
      throw e;
    }
    // SIM firmware and demo: the status names the dummy cell (for the cell choice and the files).
    if (this.info.sim === true) this.status = await client.request('status').catch(() => null);
    const proto = Number(this.info.proto);
    if (proto !== PROTO_VERSION) {
      this.note(t('conn.protoMismatch', { proto: String(this.info.proto), app: PROTO_VERSION }), 'warn');
      this.notify(friendlyConn('protoMismatch', { proto: String(this.info.proto), app: PROTO_VERSION }), false);
    }
    this.state = 'connected';
    this.changed();
  }

  async disconnect(): Promise<void> {
    const c = this.client;
    if (!c) return;
    await c.close().catch(() => {});
  }

  /** Run fn with the client; errors go to the log and are rethrown. */
  async withClient<T>(fn: (c: DeviceClient) => Promise<T>): Promise<T> {
    const c = this.client;
    if (!c) throw new Error(t('conn.disconnected'));
    try {
      return await fn(c);
    } catch (e) {
      this.note(errText(e), 'error');
      throw e;
    }
  }

  /** SIM firmware and demo: switch the dummy cell model (sim_cell) and read the status again. */
  async selectSimCell(cell: string): Promise<void> {
    try {
      await this.withClient(async (c) => {
        await c.request('sim_cell', { cell });
        this.status = await c.request('status');
      });
    } finally {
      this.changed();
    }
  }

  get isSim(): boolean {
    return this.info?.sim === true;
  }
}

export function errText(e: unknown): string {
  if (e instanceof DeviceError && e.reply) return t('err.generic', { msg: formatErr(e.reply) });
  if (e instanceof Error) return t('err.generic', { msg: e.message });
  return t('err.generic', { msg: String(e) });
}
