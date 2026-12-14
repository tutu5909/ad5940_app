import type { Transport, TransportSink } from '../src/proto/transport';

/** In-memory transport: records written lines, lets the test feed device lines. */
export class FakeTransport implements Transport {
  readonly name = 'fake';
  sent: string[] = [];
  sink: TransportSink | null = null;
  failWrites = false;
  closed = false;

  async open(sink: TransportSink): Promise<void> {
    this.sink = sink;
  }

  async writeLine(line: string): Promise<void> {
    if (this.failWrites) throw new Error('write failed');
    this.sent.push(line);
  }

  async close(): Promise<void> {
    this.closed = true;
  }

  /** Feed device lines (objects are JSON-encoded). */
  feed(...lines: (string | Record<string, unknown>)[]): void {
    for (const l of lines) this.sink?.onLine(typeof l === 'string' ? l : JSON.stringify(l));
  }

  /** Parsed command lines sent so far. */
  sentObjs(): Record<string, unknown>[] {
    return this.sent.map((l) => JSON.parse(l) as Record<string, unknown>);
  }

  lastSent(): Record<string, unknown> {
    return JSON.parse(this.sent[this.sent.length - 1] ?? 'null') as Record<string, unknown>;
  }

  drop(reason = 'device disconnected'): void {
    this.sink?.onClose(reason);
  }
}

/** Let pending promise callbacks and microtasks run. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}
