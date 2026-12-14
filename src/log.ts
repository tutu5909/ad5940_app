/**
 * Communication log model: a bounded list of entries (sent lines, received
 * lines, app notes). "pt" lines can flood the log during a measurement, so
 * they are counted and only kept when the user wants to see them.
 */
export type LogDir = 'tx' | 'rx' | 'info' | 'warn' | 'error';

export interface LogEntry {
  seq: number;
  time: Date;
  dir: LogDir;
  text: string;
  /** Received data point line ("type":"pt"). */
  isPoint: boolean;
}

export const LOG_MAX_ENTRIES = 5000;

export class LogModel {
  private entries: LogEntry[] = [];
  private seq = 0;
  /** Points not stored because showPoints was off. */
  hiddenPoints = 0;
  showPoints = false;
  private readonly listeners = new Set<(e: LogEntry | null) => void>();

  constructor(readonly maxEntries = LOG_MAX_ENTRIES) {}

  add(dir: LogDir, text: string, isPoint = false, time = new Date()): LogEntry | null {
    if (isPoint && !this.showPoints) {
      this.hiddenPoints++;
      this.notify(null);
      return null;
    }
    const e: LogEntry = { seq: ++this.seq, time, dir, text, isPoint };
    this.entries.push(e);
    if (this.entries.length > this.maxEntries) this.entries.splice(0, this.entries.length - this.maxEntries);
    this.notify(e);
    return e;
  }

  all(): readonly LogEntry[] {
    return this.entries;
  }

  clear(): void {
    this.entries = [];
    this.hiddenPoints = 0;
    this.notify(null);
  }

  /** Listener gets the new entry, or null when the whole log must be redrawn. */
  subscribe(fn: (e: LogEntry | null) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Plain text for saving: "HH:MM:SS.mmm >> line". */
  toText(): string {
    return this.entries.map(formatEntry).join('\n') + '\n';
  }

  private notify(e: LogEntry | null): void {
    for (const fn of this.listeners) fn(e);
  }
}

const PREFIX: Record<LogDir, string> = { tx: '>>', rx: '<<', info: '--', warn: '!!', error: '!!' };

export function formatTime(d: Date): string {
  const p = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

export function formatEntry(e: LogEntry): string {
  return `${formatTime(e.time)} ${PREFIX[e.dir]} ${e.text}`;
}
