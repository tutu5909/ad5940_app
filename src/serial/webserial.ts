/**
 * Web Serial transport (Chrome/Edge). The board is a USB CDC device
 * (ad5940_firmware docs/PROTOCOL.md, "Transport").
 */
import { LineSplitter } from '../proto/lines';
import type { Transport, TransportSink } from '../proto/transport';

/** Raspberry Pi USB vendor id used by the Pico SDK default descriptors
 *  (ad5940_firmware DECISIONS D-067: 2E8A:000A). */
export const RPI_USB_VID = 0x2e8a;

/** Baud rate is ignored by USB CDC, but 1200 baud reboots the RP2040 into
 *  its USB bootloader (PROTOCOL.md, "Transport"), so never use 1200. */
export const BAUD_RATE = 115_200;

export function webSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

function hex4(n: number | undefined): string {
  return n === undefined ? '????' : n.toString(16).toUpperCase().padStart(4, '0');
}

export function portLabel(port: SerialPort): string {
  const info = port.getInfo();
  return `USB ${hex4(info.usbVendorId)}:${hex4(info.usbProductId)}`;
}

/** Ask the user to pick a port. allPorts=false shows only Raspberry Pi devices. */
export async function requestPort(allPorts: boolean): Promise<SerialPort> {
  const filters = allPorts ? [] : [{ usbVendorId: RPI_USB_VID }];
  return navigator.serial.requestPort({ filters });
}

export class WebSerialTransport implements Transport {
  readonly name: string;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private sink: TransportSink | null = null;
  private closing = false;
  private closedReported = false;
  private readLoopDone: Promise<void> = Promise.resolve();
  private writeChain: Promise<void> = Promise.resolve();
  private readonly encoder = new TextEncoder();
  private readonly onDisconnect = (ev: Event): void => {
    if ((ev as Event & { target: unknown }).target === this.port) this.reportClose('device disconnected');
  };

  constructor(private readonly port: SerialPort) {
    this.name = portLabel(port);
  }

  async open(sink: TransportSink): Promise<void> {
    this.sink = sink;
    await this.port.open({ baudRate: BAUD_RATE, bufferSize: 16384 });
    // The firmware sends "hello" when the host raises DTR (PROTOCOL.md, "Transport").
    try {
      await this.port.setSignals({ dataTerminalReady: true, requestToSend: true });
    } catch {
      // Some platforms set DTR on open and refuse setSignals; nothing to do.
    }
    if (!this.port.writable || !this.port.readable) throw new Error('port has no streams');
    this.writer = this.port.writable.getWriter();
    navigator.serial.addEventListener('disconnect', this.onDisconnect);
    const splitter = new LineSplitter((line) => this.sink?.onLine(line));
    this.readLoopDone = this.readLoop(splitter);
  }

  private async readLoop(splitter: LineSplitter): Promise<void> {
    const readable = this.port.readable;
    if (!readable) return;
    this.reader = readable.getReader();
    try {
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) splitter.push(value);
      }
    } catch (e) {
      if (!this.closing) this.reportClose(`read error: ${String((e as Error)?.message ?? e)}`);
    } finally {
      this.reader.releaseLock();
      this.reader = null;
    }
    if (!this.closing) this.reportClose('port closed');
  }

  writeLine(line: string): Promise<void> {
    const data = this.encoder.encode(line + '\n');
    const next = this.writeChain.then(async () => {
      if (!this.writer) throw new Error('port not open');
      await this.writer.write(data);
    });
    this.writeChain = next.catch(() => {});
    return next;
  }

  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    navigator.serial.removeEventListener('disconnect', this.onDisconnect);
    try {
      await this.reader?.cancel();
    } catch {
      /* already gone */
    }
    await this.readLoopDone.catch(() => {});
    try {
      await this.writeChain;
      this.writer?.releaseLock();
    } catch {
      /* ignore */
    }
    this.writer = null;
    try {
      await this.port.close();
    } catch {
      /* unplugged: nothing to close */
    }
    this.reportClose('closed');
  }

  private reportClose(reason: string): void {
    if (this.closedReported) return;
    this.closedReported = true;
    this.sink?.onClose(reason);
  }
}
