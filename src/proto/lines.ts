/**
 * Splits the byte stream from the serial port into text lines.
 *
 * Device lines end with "\n" and are UTF-8 (ad5940_firmware docs/PROTOCOL.md,
 * "Transport"). A trailing "\r" is dropped too, in case a terminal program
 * or an older build adds one. A multi-byte UTF-8 character split between two
 * USB packets is kept whole by the streaming TextDecoder.
 */

/** Device lines are at most 511 characters (PROTOCOL.md, "Transport").
 *  Anything much longer is noise (wrong port, wrong baud): cut it off so a
 *  stream without "\n" cannot grow the buffer forever. */
export const MAX_RX_LINE_CHARS = 4096;

export class LineSplitter {
  private readonly decoder = new TextDecoder('utf-8', { fatal: false });
  private buf = '';
  /** Number of lines cut off because they were longer than MAX_RX_LINE_CHARS. */
  overflows = 0;

  constructor(private readonly onLine: (line: string) => void) {}

  push(chunk: Uint8Array): void {
    this.pushText(this.decoder.decode(chunk, { stream: true }));
  }

  pushText(text: string): void {
    this.buf += text;
    let nl = this.buf.indexOf('\n');
    while (nl >= 0) {
      let line = this.buf.slice(0, nl);
      this.buf = this.buf.slice(nl + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      this.onLine(line);
      nl = this.buf.indexOf('\n');
    }
    if (this.buf.length > MAX_RX_LINE_CHARS) {
      this.overflows++;
      this.buf = '';
    }
  }

  /** Text received after the last "\n" (normally empty). */
  get pending(): string {
    return this.buf;
  }

  reset(): void {
    this.buf = '';
    this.decoder.decode(); // flush decoder state
  }
}
