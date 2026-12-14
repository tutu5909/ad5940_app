/**
 * Replays a session recorded from simdev (tools/record-sim.mjs) through the
 * real DeviceClient: every line the client writes must equal the next ">>"
 * line of the recording; "<<" lines are fed to the client one per macrotask,
 * so the client can react (send abort, queue commands) between them, as with
 * a real port.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DeviceClient, DeviceError, type LongResult } from '../src/proto/client';
import type { Msg, Params } from '../src/proto/protocol';
import type { Transport, TransportSink } from '../src/proto/transport';

export const FIXTURES = resolve(__dirname, 'fixtures');

interface Item {
  dir: '>>' | '<<';
  line: string;
  written: boolean;
}

export function readSession(name: string): Item[] {
  const text = readFileSync(resolve(FIXTURES, `${name}.session`), 'utf8');
  const items: Item[] = [];
  for (const raw of text.split('\n')) {
    if (raw.startsWith('>> ') || raw.startsWith('<< ')) items.push({ dir: raw.slice(0, 2) as '>>' | '<<', line: raw.slice(3), written: false });
  }
  return items;
}

export class ReplayTransport implements Transport {
  readonly name = 'replay';
  readonly errors: string[] = [];
  private pos = 0;
  private sink: TransportSink | null = null;
  private scheduled = false;

  constructor(readonly items: Item[]) {}

  async open(sink: TransportSink): Promise<void> {
    this.sink = sink;
    this.schedule();
  }

  async writeLine(line: string): Promise<void> {
    // Strict: the write must come exactly where it came in the recording,
    // i.e. after every device line before it and before any line after it.
    // Lines are fed one per macrotask, so the client's reactions (also through
    // its queue, which runs in microtasks) land in the same place.
    let i = this.pos;
    while (i < this.items.length && this.items[i]!.dir === '>>' && this.items[i]!.written) i++;
    const it = this.items[i];
    if (!it || it.dir !== '>>') {
      this.errors.push(`write at line ${i} where the recording has ${it ? it.line : 'its end'}: ${line}`);
      // Mark the next expected write as done anyway, so the replay ends with
      // a clear error instead of a test timeout.
      const k = this.items.findIndex((x, n) => n >= this.pos && x.dir === '>>' && !x.written);
      if (k >= 0) this.items[k]!.written = true;
      this.schedule();
      return;
    }
    if (it.line !== line) this.errors.push(`line ${i}: expected ${it.line}\n           got      ${line}`);
    it.written = true;
    this.schedule();
  }

  async close(): Promise<void> {
    this.sink?.onClose('closed');
  }

  /** True when the replay waits for the client (or reached the end) and has nothing to send. */
  get waiting(): boolean {
    if (this.scheduled) return false;
    const it = this.items[this.pos];
    return it === undefined || (it.dir === '>>' && !it.written);
  }

  get finished(): boolean {
    return this.pos >= this.items.length;
  }

  /** Lines of the recording not replayed yet (for error messages). */
  get rest(): string[] {
    return this.items.slice(this.pos).map((it) => `${it.dir} ${it.line}`);
  }

  async idle(): Promise<void> {
    for (let i = 0; i < 10_000 && !this.waiting; i++) await new Promise((r) => setTimeout(r, 0));
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    setTimeout(() => {
      this.scheduled = false;
      this.step();
    }, 0);
  }

  private step(): void {
    while (this.pos < this.items.length) {
      const it = this.items[this.pos]!;
      if (it.dir === '>>') {
        if (!it.written) return; // wait for the client
        this.pos++;
        continue;
      }
      this.pos++;
      this.sink?.onLine(it.line);
      this.schedule();
      return;
    }
  }
}

// ---- session scripts (tests/fixtures/sessions.json) -----------------------

export interface Step {
  cmd?: string;
  params?: Params;
  long?: boolean;
  raw?: string;
  at?: Record<string, Step[]>;
}

export interface SessionDef {
  name: string;
  speed?: number;
  args?: string[];
  steps: Step[];
}

export function sessionDef(name: string): SessionDef {
  const all = JSON.parse(readFileSync(resolve(FIXTURES, 'sessions.json'), 'utf8')) as { sessions: SessionDef[] };
  const def = all.sessions.find((s) => s.name === name);
  if (!def) throw new Error(`no session ${name}`);
  return def;
}

export interface StepResult {
  step: Step;
  ack?: Msg;
  err?: DeviceError;
  long?: LongResult;
  /** Data lines of a long command (pt, st, cal ...). */
  lines: Msg[];
  /** Results of actions triggered during this command ("at"). */
  side: StepResult[];
}

export interface Replayed {
  client: DeviceClient;
  transport: ReplayTransport;
  results: StepResult[];
  /** Every message received, in order. */
  received: Msg[];
}

async function runStep(c: DeviceClient, tr: ReplayTransport, step: Step): Promise<StepResult> {
  const r: StepResult = { step, lines: [], side: [] };
  const capture = (e: unknown): void => {
    if (e instanceof DeviceError) r.err = e;
    else throw e;
  };
  if (step.raw !== undefined) {
    await c.sendRaw(step.raw);
    await tr.idle();
    return r;
  }
  const cmd = step.cmd!;
  if (cmd === 'abort') {
    await c.abort().then((a) => (r.ack = a), capture);
    return r;
  }
  if (!step.long) {
    await c.request(cmd, step.params ?? {}).then((a) => (r.ack = a), capture);
    return r;
  }
  const side: Promise<StepResult>[] = [];
  await c
    .runLong(cmd, step.params ?? {}, {
      onAck: (a) => (r.ack = a),
      onLine: (m) => {
        r.lines.push(m);
        for (const action of step.at?.[String(r.lines.length)] ?? []) side.push(runStep(c, tr, action));
      },
    })
    .then((res) => (r.long = res), capture);
  r.side = await Promise.all(side);
  return r;
}

/** Run a recorded session through a new DeviceClient. */
export async function replay(name: string): Promise<Replayed> {
  const transport = new ReplayTransport(readSession(name));
  const client = new DeviceClient(transport);
  const received: Msg[] = [];
  client.addListener({ rx: (_l, m) => m && received.push(m) });
  await client.open();
  // The recorder waited for "hello" before the first command; do the same.
  await transport.idle();
  const results: StepResult[] = [];
  for (const step of sessionDef(name).steps) results.push(await runStep(client, transport, step));
  await transport.idle();
  return { client, transport, results, received };
}
