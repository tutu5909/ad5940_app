/**
 * Live recording: the points of a running measurement go straight to a CSV
 * file on the disk (File System Access API, Chrome and Edge), so a long run is
 * kept whole even when the measurement in memory thins itself (DECISIONS
 * A-019). The file has the start metadata at the top and, unlike a file saved
 * after the run, the end metadata ("# result: ..." and the done fields) after
 * the rows; potctl and pandas (comment="#") read it the same.
 */
import type { Msg } from '../proto/protocol';
import type { Measurement } from '../tech/measurement';
import { endMeta, headerRow, metaLines, ptRow, startMeta, type CsvOptions } from './csv';

/** What the recorder needs from a FileSystemWritableFileStream. */
export interface WritableLike {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}

/** Write to the disk at least this often while measuring (as potctl, D-068). */
export const RECORD_FLUSH_MS = 1000;

export class LiveRecorder {
  private fields: string[] | null = null;
  private buf: string[] = [];
  private lastFlush = 0;
  private chain: Promise<void> = Promise.resolve();
  rows = 0;
  error: Error | null = null;

  constructor(
    private readonly out: WritableLike,
    readonly fileName: string,
    private readonly opts: CsvOptions = {},
    private readonly now: () => number = () => Date.now(),
    private readonly onError: (e: Error) => void = () => {},
  ) {
    if (opts.excel) this.buf.push('﻿');
  }

  private write(text: string): void {
    if (this.error || !text) return;
    this.chain = this.chain.then(() => (this.error ? undefined : this.out.write(text))).catch((e: unknown) => {
      if (this.error) return;
      this.error = e instanceof Error ? e : new Error(String(e));
      this.onError(this.error);
    });
  }

  private flush(): void {
    this.write(this.buf.join(''));
    this.buf = [];
    this.lastFlush = this.now();
  }

  /** After the ack: the start metadata. */
  start(m: Measurement): void {
    this.buf.push(metaLines(startMeta(m, this.opts)));
    this.flush();
  }

  /** After m.addPoint(pt): one row (the header comes with the first point). */
  point(m: Measurement, pt: Msg): void {
    if (!this.fields) {
      this.fields = [...m.fields];
      this.buf.push(headerRow(this.fields, this.opts.excel));
    }
    this.buf.push(ptRow(pt, this.fields, this.opts.excel));
    this.rows++;
    if (this.now() - this.lastFlush >= RECORD_FLUSH_MS) this.flush();
  }

  /** After m.finish(): the end metadata, then close the file. */
  async finish(m: Measurement): Promise<void> {
    if (!this.fields) {
      if (this.buf.length === 0 && this.rows === 0 && !m.ack) this.buf.push(metaLines(startMeta(m, this.opts)));
      this.fields = [...m.fields];
      this.buf.push(headerRow(this.fields, this.opts.excel));
    }
    this.buf.push(metaLines(endMeta(m, this.rows, 1)));
    this.flush();
    await this.chain;
    try {
      await this.out.close();
    } catch (e) {
      if (!this.error) {
        this.error = e instanceof Error ? e : new Error(String(e));
        this.onError(this.error);
      }
    }
  }
}

interface SaveFilePicker {
  showSaveFilePicker(o: { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }): Promise<{ name: string; createWritable(): Promise<WritableLike> }>;
}

export function canRecord(): boolean {
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window;
}

/** Ask for a file to record to; null when the user cancels. Call from a click. */
export async function pickRecordFile(suggestedName: string): Promise<{ out: WritableLike; name: string } | null> {
  try {
    const handle = await (window as unknown as SaveFilePicker).showSaveFilePicker({
      suggestedName,
      types: [{ description: 'CSV', accept: { 'text/csv': ['.csv'] } }],
    });
    return { out: await handle.createWritable(), name: handle.name };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    throw e;
  }
}
