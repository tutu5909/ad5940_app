/**
 * A line transport between the app and the device. Implemented by the Web
 * Serial port (src/serial/webserial.ts), by test fakes and later by the demo
 * device (ROADMAP A6). The client (client.ts) only sees whole text lines.
 */
export interface TransportSink {
  /** One line from the device, without the line end. */
  onLine(line: string): void;
  /** The transport closed (unplugged, closed by the app, read error). Called once. */
  onClose(reason: string): void;
}

export interface Transport {
  /** Short name for the UI and the log, e.g. "USB 2E8A:000A". */
  readonly name: string;
  open(sink: TransportSink): Promise<void>;
  /** Write one line; the transport adds "\n". */
  writeLine(line: string): Promise<void>;
  close(): Promise<void>;
}
