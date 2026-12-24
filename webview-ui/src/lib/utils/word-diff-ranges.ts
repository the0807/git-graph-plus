/* Ranges in the two sequences a word diff compares. Ported from VS Code, see wordDiff.ts. */

export class OffsetRange {
  constructor(readonly start: number, readonly endExclusive: number) {}
  static ofLength(n: number) { return new OffsetRange(0, n); }
  get isEmpty() { return this.start === this.endExclusive; }
  get length() { return this.endExclusive - this.start; }
  delta(d: number) { return new OffsetRange(this.start + d, this.endExclusive + d); }
  deltaStart(d: number) { return new OffsetRange(this.start + d, this.endExclusive); }
  deltaEnd(d: number) { return new OffsetRange(this.start, this.endExclusive + d); }
  join(o: OffsetRange) {
    return new OffsetRange(Math.min(this.start, o.start), Math.max(this.endExclusive, o.endExclusive));
  }
  intersect(o: OffsetRange): OffsetRange | undefined {
    const s = Math.max(this.start, o.start);
    const e = Math.min(this.endExclusive, o.endExclusive);
    return s <= e ? new OffsetRange(s, e) : undefined;
  }
  intersects(o: OffsetRange) {
    return Math.max(this.start, o.start) < Math.min(this.endExclusive, o.endExclusive);
  }
}

export class OffsetPair {
  static readonly zero = new OffsetPair(0, 0);
  static readonly max = new OffsetPair(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  constructor(readonly offset1: number, readonly offset2: number) {}
  delta(d: number) { return d === 0 ? this : new OffsetPair(this.offset1 + d, this.offset2 + d); }
  equals(o: OffsetPair) { return this.offset1 === o.offset1 && this.offset2 === o.offset2; }
}

export class SequenceDiff {
  constructor(readonly seq1Range: OffsetRange, readonly seq2Range: OffsetRange) {}

  static fromOffsetPairs(start: OffsetPair, endExclusive: OffsetPair) {
    return new SequenceDiff(
      new OffsetRange(start.offset1, endExclusive.offset1),
      new OffsetRange(start.offset2, endExclusive.offset2),
    );
  }

  /** The equal stretches between `diffs` (sorted) in a sequence of `length1`. */
  static invert(diffs: SequenceDiff[], length1: number): SequenceDiff[] {
    const out: SequenceDiff[] = [];
    for (let i = 0; i <= diffs.length; i++) {
      const prev = i === 0 ? undefined : diffs[i - 1];
      const next = i === diffs.length ? undefined : diffs[i];
      out.push(SequenceDiff.fromOffsetPairs(
        prev ? prev.getEndExclusives() : OffsetPair.zero,
        next
          ? next.getStarts()
          : new OffsetPair(length1, (prev ? prev.seq2Range.endExclusive - prev.seq1Range.endExclusive : 0) + length1),
      ));
    }
    return out;
  }

  swap() { return new SequenceDiff(this.seq2Range, this.seq1Range); }
  join(o: SequenceDiff) { return new SequenceDiff(this.seq1Range.join(o.seq1Range), this.seq2Range.join(o.seq2Range)); }
  delta(d: number) { return d === 0 ? this : new SequenceDiff(this.seq1Range.delta(d), this.seq2Range.delta(d)); }
  deltaStart(d: number) {
    return d === 0 ? this : new SequenceDiff(this.seq1Range.deltaStart(d), this.seq2Range.deltaStart(d));
  }
  deltaEnd(d: number) { return d === 0 ? this : new SequenceDiff(this.seq1Range.deltaEnd(d), this.seq2Range.deltaEnd(d)); }
  intersect(o: SequenceDiff): SequenceDiff | undefined {
    const a = this.seq1Range.intersect(o.seq1Range);
    const b = this.seq2Range.intersect(o.seq2Range);
    return a && b ? new SequenceDiff(a, b) : undefined;
  }
  getStarts() { return new OffsetPair(this.seq1Range.start, this.seq2Range.start); }
  getEndExclusives() { return new OffsetPair(this.seq1Range.endExclusive, this.seq2Range.endExclusive); }
}
