/**
 * Splits a stream at the lines `<mark> <rest>` a remote shell writes into it.
 * The mark is random, so what a command prints can't hold it. A mark can
 * follow text without a line break, and be cut anywhere between two chunks.
 */
export class MarkScanner {
  private readonly mark: Buffer;
  private tail: Buffer = Buffer.alloc(0);

  constructor(mark: string, private readonly on: { data(bytes: Buffer): void; mark(rest: string): void }) {
    this.mark = Buffer.from(`${mark} `);
  }

  push(chunk: Buffer): void {
    let rest = this.tail.length ? Buffer.concat([this.tail, chunk]) : chunk;
    for (;;) {
      const start = rest.indexOf(this.mark);
      if (start < 0) break;
      const end = rest.indexOf('\n', start);
      if (start > 0) this.on.data(rest.subarray(0, start));
      if (end < 0) {
        this.tail = Buffer.from(rest.subarray(start));
        return;
      }
      this.on.mark(rest.subarray(start + this.mark.length, end).toString());
      rest = rest.subarray(end + 1);
    }
    // The end may be the start of a mark.
    const keep = Math.min(rest.length, this.mark.length - 1);
    if (rest.length > keep) this.on.data(rest.subarray(0, rest.length - keep));
    this.tail = Buffer.from(rest.subarray(rest.length - keep));
  }

  /** The stream ended: what was held back was no mark. */
  end(): void {
    if (this.tail.length) this.on.data(this.tail);
    this.tail = Buffer.alloc(0);
  }
}
