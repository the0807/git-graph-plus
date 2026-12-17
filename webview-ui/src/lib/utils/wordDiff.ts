/*
 * Character-level ("inner") changes of a diff, computed the way VS Code's diff
 * editor computes them, so the marks match what users see there. Ported from
 * VS Code (MIT License, Copyright (c) Microsoft Corporation):
 * src/vs/editor/common/diff/defaultLinesDiffComputer/ (refineDiff, the
 * dynamic-programming and Myers algorithms, LinesSliceCharSequence and the
 * heuristic sequence optimizations), with whitespace trimmed per line as in
 * the editor's default (diffEditor.ignoreTrimWhitespace).
 */

/** A changed span inside a line, as [start, end) offsets into its text. Empty marks an insertion point. */
export interface CharRange {
  start: number;
  end: number;
}

/** The marks of one diff line: the whole line, or spans inside it. */
export interface LineMarks {
  full: boolean;
  ranges: CharRange[];
}

// Past this many characters in a change block, show the line colour only.
const MAX_BLOCK_CHARS = 20_000;

// Myers costs about (edit distance)^2 steps, so two large, mostly different
// blocks would freeze the webview for seconds. Like VS Code on its diff
// timeout, give up past this many steps (a block, or a whole file) and show
// the line colour only.
const MAX_BLOCK_STEPS = 300_000;
const MAX_FILE_STEPS = 1_500_000;

/** Work left for refining one file's hunks; share one across its hunks. */
export interface WordDiffBudget {
  steps: number;
}

export function createWordDiffBudget(): WordDiffBudget {
  return { steps: MAX_FILE_STEPS };
}

// ── Ranges ──────────────────────────────────────────────────────────────

class OffsetRange {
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

class OffsetPair {
  static readonly zero = new OffsetPair(0, 0);
  static readonly max = new OffsetPair(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  constructor(readonly offset1: number, readonly offset2: number) {}
  delta(d: number) { return d === 0 ? this : new OffsetPair(this.offset1 + d, this.offset2 + d); }
  equals(o: OffsetPair) { return this.offset1 === o.offset1 && this.offset2 === o.offset2; }
}

class SequenceDiff {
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

// ── Character sequence of a block of lines ──────────────────────────────

const enum CharCode { LineFeed = 10, CarriageReturn = 13, Space = 32, Tab = 9, Comma = 44, Semicolon = 59 }

function isWordChar(c: number): boolean {
  return (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57);
}

const enum Category { WordLower, WordUpper, WordNumber, End, Other, Separator, Space, LineBreakCR, LineBreakLF }

const CATEGORY_SCORE: Record<Category, number> = {
  [Category.WordLower]: 0,
  [Category.WordUpper]: 0,
  [Category.WordNumber]: 0,
  [Category.End]: 10,
  [Category.Other]: 2,
  [Category.Separator]: 30,
  [Category.Space]: 3,
  [Category.LineBreakCR]: 10,
  [Category.LineBreakLF]: 10,
};

function category(c: number): Category {
  if (c === CharCode.LineFeed) return Category.LineBreakLF;
  if (c === CharCode.CarriageReturn) return Category.LineBreakCR;
  if (c === CharCode.Space || c === CharCode.Tab) return Category.Space;
  if (c >= 97 && c <= 122) return Category.WordLower;
  if (c >= 65 && c <= 90) return Category.WordUpper;
  if (c >= 48 && c <= 57) return Category.WordNumber;
  if (c === -1) return Category.End;
  if (c === CharCode.Comma || c === CharCode.Semicolon) return Category.Separator;
  return Category.Other;
}

/** Index of the last item matching a monotonous predicate (true...true false...false), or -1. */
function findLastIdx<T>(arr: readonly T[], pred: (v: T) => boolean): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pred(arr[mid])) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Index of the first item matching a monotonous predicate (false...false true...true), or arr.length. */
function findFirstIdx<T>(arr: readonly T[], pred: (v: T) => boolean): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pred(arr[mid])) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * The lines of one side of a change block as one character sequence: each line
 * trimmed of leading/trailing whitespace and followed by a line feed.
 */
class CharSequence {
  readonly elements: number[] = [];
  /** Offset of each line's first element. */
  readonly lineStarts: number[] = [];
  /** Trimmed length of each line (its line feed sits right after). */
  readonly lineLengths: number[] = [];
  /** Leading whitespace trimmed from each line. */
  readonly leading: number[] = [];

  constructor(lines: readonly string[]) {
    for (const raw of lines) {
      const startTrimmed = raw.trimStart();
      const text = startTrimmed.trimEnd();
      this.lineStarts.push(this.elements.length);
      this.lineLengths.push(text.length);
      this.leading.push(raw.length - startTrimmed.length);
      for (let i = 0; i < text.length; i++) this.elements.push(text.charCodeAt(i));
      this.elements.push(CharCode.LineFeed);
    }
  }

  get length() { return this.elements.length; }
  getElement(i: number) { return this.elements[i]; }
  isStronglyEqual(a: number, b: number) { return this.elements[a] === this.elements[b]; }

  getText(r: OffsetRange): string {
    return String.fromCharCode(...this.elements.slice(r.start, r.endExclusive));
  }

  getBoundaryScore(i: number): number {
    const prev = category(i > 0 ? this.elements[i - 1] : -1);
    const next = category(i < this.elements.length ? this.elements[i] : -1);
    if (prev === Category.LineBreakCR && next === Category.LineBreakLF) return 0;
    if (prev === Category.LineBreakLF) return 150;
    let score = 0;
    if (prev !== next) {
      score += 10;
      if (prev === Category.WordLower && next === Category.WordUpper) score += 1;
    }
    score += CATEGORY_SCORE[prev];
    score += CATEGORY_SCORE[next];
    return score;
  }

  findWordContaining(i: number): OffsetRange | undefined {
    if (i < 0 || i >= this.elements.length || !isWordChar(this.elements[i])) return undefined;
    let s = i;
    while (s > 0 && isWordChar(this.elements[s - 1])) s--;
    let e = i;
    while (e < this.elements.length && isWordChar(this.elements[e])) e++;
    return new OffsetRange(s, e);
  }

  private lineOf(offset: number): number {
    return Math.max(0, findLastIdx(this.lineStarts, (s) => s <= offset));
  }

  countLinesIn(r: OffsetRange): number {
    return this.lineOf(r.endExclusive) - this.lineOf(r.start);
  }

  extendToFullLines(r: OffsetRange): OffsetRange {
    const startIdx = findLastIdx(this.lineStarts, (s) => s <= r.start);
    const endIdx = findFirstIdx(this.lineStarts, (s) => r.endExclusive <= s);
    return new OffsetRange(
      startIdx === -1 ? 0 : this.lineStarts[startIdx],
      endIdx === this.lineStarts.length ? this.elements.length : this.lineStarts[endIdx],
    );
  }
}

// ── Diff algorithms ─────────────────────────────────────────────────────

function trivialDiff(a: CharSequence, b: CharSequence): SequenceDiff[] {
  return [new SequenceDiff(OffsetRange.ofLength(a.length), OffsetRange.ofLength(b.length))];
}

/** LCS by dynamic programming, preferring long runs of equal elements. */
function dynamicProgrammingDiff(a: CharSequence, b: CharSequence): SequenceDiff[] {
  if (a.length === 0 || b.length === 0) return trivialDiff(a, b);
  const w = a.length;
  const lcs = new Float64Array(w * b.length);
  const dir = new Uint8Array(w * b.length); // 1: up, 2: left, 3: diagonal
  const run = new Uint32Array(w * b.length);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      const k = i + j * w;
      const up = i === 0 ? 0 : lcs[k - 1];
      const left = j === 0 ? 0 : lcs[k - w];
      let diag: number;
      if (a.getElement(i) === b.getElement(j)) {
        diag = i === 0 || j === 0 ? 0 : lcs[k - 1 - w];
        if (i > 0 && j > 0 && dir[k - 1 - w] === 3) diag += run[k - 1 - w];
        diag += 1;
      } else {
        diag = -1;
      }
      const best = Math.max(up, left, diag);
      if (best === diag) {
        run[k] = (i > 0 && j > 0 ? run[k - 1 - w] : 0) + 1;
        dir[k] = 3;
      } else if (best === up) {
        run[k] = 0;
        dir[k] = 1;
      } else {
        run[k] = 0;
        dir[k] = 2;
      }
      lcs[k] = best;
    }
  }

  const out: SequenceDiff[] = [];
  let last1 = a.length;
  let last2 = b.length;
  const report = (i: number, j: number) => {
    if (i + 1 !== last1 || j + 1 !== last2) {
      out.push(new SequenceDiff(new OffsetRange(i + 1, last1), new OffsetRange(j + 1, last2)));
    }
    last1 = i;
    last2 = j;
  };
  let i = a.length - 1;
  let j = b.length - 1;
  while (i >= 0 && j >= 0) {
    const d = dir[i + j * w];
    if (d === 3) {
      report(i, j);
      i--;
      j--;
    } else if (d === 1) {
      i--;
    } else {
      j--;
    }
  }
  report(-1, -1);
  return out.reverse();
}

class SnakePath {
  constructor(readonly prev: SnakePath | null, readonly x: number, readonly y: number, readonly length: number) {}
}

/** Myers' O(ND) diff, for blocks too large for the quadratic algorithm. */
function myersDiff(a: CharSequence, b: CharSequence, budget: WordDiffBudget): SequenceDiff[] | null {
  if (a.length === 0 || b.length === 0) return trivialDiff(a, b);
  const limit = Math.min(MAX_BLOCK_STEPS, budget.steps);
  let steps = 0;
  const slide = (x: number, y: number) => {
    while (x < a.length && y < b.length && a.getElement(x) === b.getElement(y)) {
      x++;
      y++;
    }
    return x;
  };
  const maxX = new Map<number, number>();
  const paths = new Map<number, SnakePath | null>();
  maxX.set(0, slide(0, 0));
  paths.set(0, maxX.get(0) === 0 ? null : new SnakePath(null, 0, 0, maxX.get(0)!));

  let k: number;
  let d = 0;
  loop: for (;;) {
    d++;
    const lowerBound = -Math.min(d, b.length + (d % 2));
    const upperBound = Math.min(d, a.length + (d % 2));
    steps += upperBound - lowerBound + 1;
    if (steps > limit) {
      budget.steps -= steps;
      return null;
    }
    for (k = lowerBound; k <= upperBound; k += 2) {
      const maxXofDLineTop = k === upperBound ? -1 : (maxX.get(k + 1) ?? 0);
      const maxXofDLineLeft = k === lowerBound ? -1 : (maxX.get(k - 1) ?? 0) + 1;
      const x = Math.min(Math.max(maxXofDLineTop, maxXofDLineLeft), a.length);
      const y = x - k;
      if (x > a.length || y > b.length) continue;
      const newMaxX = slide(x, y);
      maxX.set(k, newMaxX);
      const lastPath = (x === maxXofDLineTop ? paths.get(k + 1) : paths.get(k - 1)) ?? null;
      paths.set(k, newMaxX !== x ? new SnakePath(lastPath, x, y, newMaxX - x) : lastPath);
      if (maxX.get(k) === a.length && maxX.get(k)! - k === b.length) break loop;
    }
  }

  budget.steps -= steps;
  let path = paths.get(k) ?? null;
  const out: SequenceDiff[] = [];
  let lastX = a.length;
  let lastY = b.length;
  for (;;) {
    const endX = path ? path.x + path.length : 0;
    const endY = path ? path.y + path.length : 0;
    if (endX !== lastX || endY !== lastY) {
      out.push(new SequenceDiff(new OffsetRange(endX, lastX), new OffsetRange(endY, lastY)));
    }
    if (!path) break;
    lastX = path.x;
    lastY = path.y;
    path = path.prev;
  }
  return out.reverse();
}

// ── Heuristic optimizations (VS Code's heuristicSequenceOptimizations) ──

function optimizeSequenceDiffs(a: CharSequence, b: CharSequence, diffs: SequenceDiff[]): SequenceDiff[] {
  let result = joinSequenceDiffsByShifting(a, b, diffs);
  result = joinSequenceDiffsByShifting(a, b, result);
  return shiftSequenceDiffs(a, b, result);
}

function joinSequenceDiffsByShifting(a: CharSequence, b: CharSequence, diffs: SequenceDiff[]): SequenceDiff[] {
  if (diffs.length === 0) return diffs;
  const result: SequenceDiff[] = [diffs[0]];
  for (let i = 1; i < diffs.length; i++) {
    const prev = result[result.length - 1];
    let cur = diffs[i];
    if (cur.seq1Range.isEmpty || cur.seq2Range.isEmpty) {
      const length = cur.seq1Range.start - prev.seq1Range.endExclusive;
      let d: number;
      for (d = 1; d <= length; d++) {
        if (
          a.getElement(cur.seq1Range.start - d) !== a.getElement(cur.seq1Range.endExclusive - d)
          || b.getElement(cur.seq2Range.start - d) !== b.getElement(cur.seq2Range.endExclusive - d)
        ) break;
      }
      d--;
      if (d === length) {
        result[result.length - 1] = new SequenceDiff(
          new OffsetRange(prev.seq1Range.start, cur.seq1Range.endExclusive - length),
          new OffsetRange(prev.seq2Range.start, cur.seq2Range.endExclusive - length),
        );
        continue;
      }
      cur = cur.delta(-d);
    }
    result.push(cur);
  }

  const result2: SequenceDiff[] = [];
  for (let i = 0; i < result.length - 1; i++) {
    const next = result[i + 1];
    let cur = result[i];
    if (cur.seq1Range.isEmpty || cur.seq2Range.isEmpty) {
      const length = next.seq1Range.start - cur.seq1Range.endExclusive;
      let d: number;
      for (d = 0; d < length; d++) {
        if (
          !a.isStronglyEqual(cur.seq1Range.start + d, cur.seq1Range.endExclusive + d)
          || !b.isStronglyEqual(cur.seq2Range.start + d, cur.seq2Range.endExclusive + d)
        ) break;
      }
      if (d === length) {
        result[i + 1] = new SequenceDiff(
          new OffsetRange(cur.seq1Range.start + length, next.seq1Range.endExclusive),
          new OffsetRange(cur.seq2Range.start + length, next.seq2Range.endExclusive),
        );
        continue;
      }
      if (d > 0) cur = cur.delta(d);
    }
    result2.push(cur);
  }
  if (result.length > 0) result2.push(result[result.length - 1]);
  return result2;
}

function shiftSequenceDiffs(a: CharSequence, b: CharSequence, diffs: SequenceDiff[]): SequenceDiff[] {
  for (let i = 0; i < diffs.length; i++) {
    const prev = i > 0 ? diffs[i - 1] : undefined;
    const diff = diffs[i];
    const next = i + 1 < diffs.length ? diffs[i + 1] : undefined;
    const r1 = new OffsetRange(prev ? prev.seq1Range.endExclusive + 1 : 0, next ? next.seq1Range.start - 1 : a.length);
    const r2 = new OffsetRange(prev ? prev.seq2Range.endExclusive + 1 : 0, next ? next.seq2Range.start - 1 : b.length);
    if (diff.seq1Range.isEmpty) diffs[i] = shiftDiffToBetterPosition(diff, a, b, r1, r2);
    else if (diff.seq2Range.isEmpty) diffs[i] = shiftDiffToBetterPosition(diff.swap(), b, a, r2, r1).swap();
  }
  return diffs;
}

function shiftDiffToBetterPosition(
  diff: SequenceDiff,
  a: CharSequence,
  b: CharSequence,
  r1: OffsetRange,
  r2: OffsetRange,
): SequenceDiff {
  const maxShift = 100;
  let deltaBefore = 1;
  while (
    diff.seq1Range.start - deltaBefore >= r1.start
    && diff.seq2Range.start - deltaBefore >= r2.start
    && b.isStronglyEqual(diff.seq2Range.start - deltaBefore, diff.seq2Range.endExclusive - deltaBefore)
    && deltaBefore < maxShift
  ) deltaBefore++;
  deltaBefore--;
  let deltaAfter = 0;
  while (
    diff.seq1Range.start + deltaAfter < r1.endExclusive
    && diff.seq2Range.endExclusive + deltaAfter < r2.endExclusive
    && b.isStronglyEqual(diff.seq2Range.start + deltaAfter, diff.seq2Range.endExclusive + deltaAfter)
    && deltaAfter < maxShift
  ) deltaAfter++;
  if (deltaBefore === 0 && deltaAfter === 0) return diff;

  let bestDelta = 0;
  let bestScore = -1;
  for (let delta = -deltaBefore; delta <= deltaAfter; delta++) {
    const score = a.getBoundaryScore(diff.seq1Range.start + delta)
      + b.getBoundaryScore(diff.seq2Range.start + delta)
      + b.getBoundaryScore(diff.seq2Range.endExclusive + delta);
    if (score > bestScore) {
      bestScore = score;
      bestDelta = delta;
    }
  }
  return diff.delta(bestDelta);
}

function mergeSequenceDiffs(a: SequenceDiff[], b: SequenceDiff[]): SequenceDiff[] {
  const out: SequenceDiff[] = [];
  while (a.length > 0 || b.length > 0) {
    const x = a[0];
    const y = b[0];
    const next = x && (!y || x.seq1Range.start < y.seq1Range.start) ? a.shift()! : b.shift()!;
    if (out.length > 0 && out[out.length - 1].seq1Range.endExclusive >= next.seq1Range.start) {
      out[out.length - 1] = out[out.length - 1].join(next);
    } else {
      out.push(next);
    }
  }
  return out;
}

/** Widens a change to its whole word when less than 2/3 of the word stayed equal. */
function extendDiffsToEntireWordIfAppropriate(a: CharSequence, b: CharSequence, diffs: SequenceDiff[]): SequenceDiff[] {
  const equalMappings = SequenceDiff.invert(diffs, a.length);
  const additional: SequenceDiff[] = [];
  let lastPoint = new OffsetPair(0, 0);

  const scanWord = (pair: OffsetPair, equalMapping: SequenceDiff) => {
    if (pair.offset1 < lastPoint.offset1 || pair.offset2 < lastPoint.offset2) return;
    const w1 = a.findWordContaining(pair.offset1);
    const w2 = b.findWordContaining(pair.offset2);
    if (!w1 || !w2) return;
    let w = new SequenceDiff(w1, w2);
    const equalPart = w.intersect(equalMapping)!;
    let equalChars1 = equalPart.seq1Range.length;
    let equalChars2 = equalPart.seq2Range.length;
    while (equalMappings.length > 0) {
      const next = equalMappings[0];
      if (!(next.seq1Range.intersects(w.seq1Range) || next.seq2Range.intersects(w.seq2Range))) break;
      const v1 = a.findWordContaining(next.seq1Range.start)!;
      const v2 = b.findWordContaining(next.seq2Range.start)!;
      const v = new SequenceDiff(v1, v2);
      const part = v.intersect(next)!;
      equalChars1 += part.seq1Range.length;
      equalChars2 += part.seq2Range.length;
      w = w.join(v);
      if (w.seq1Range.endExclusive >= next.seq1Range.endExclusive) equalMappings.shift();
      else break;
    }
    if (equalChars1 + equalChars2 < (w.seq1Range.length + w.seq2Range.length) * 2 / 3) additional.push(w);
    lastPoint = w.getEndExclusives();
  };

  while (equalMappings.length > 0) {
    const next = equalMappings.shift()!;
    if (next.seq1Range.isEmpty) continue;
    scanWord(next.getStarts(), next);
    scanWord(next.getEndExclusives().delta(-1), next);
  }
  return mergeSequenceDiffs(diffs, additional);
}

/** Joins changes separated by at most two equal characters. */
function removeShortMatches(diffs: SequenceDiff[]): SequenceDiff[] {
  const out: SequenceDiff[] = [];
  for (const d of diffs) {
    const last = out[out.length - 1];
    if (!last) {
      out.push(d);
      continue;
    }
    if (d.seq1Range.start - last.seq1Range.endExclusive <= 2 || d.seq2Range.start - last.seq2Range.endExclusive <= 2) {
      out[out.length - 1] = new SequenceDiff(last.seq1Range.join(d.seq1Range), last.seq2Range.join(d.seq2Range));
    } else {
      out.push(d);
    }
  }
  return out;
}

/** Joins long changes separated by a short equal stretch, then widens big changes to whole lines. */
function removeVeryShortMatchingTextBetweenLongDiffs(
  a: CharSequence,
  b: CharSequence,
  diffs: SequenceDiff[],
): SequenceDiff[] {
  let result = diffs;
  if (result.length === 0) return result;

  let counter = 0;
  let changed: boolean;
  do {
    changed = false;
    const next: SequenceDiff[] = [result[0]];
    for (let i = 1; i < result.length; i++) {
      const cur = result[i];
      const last = next[next.length - 1];
      const shouldJoin = (before: SequenceDiff, after: SequenceDiff) => {
        const gap = new OffsetRange(last.seq1Range.endExclusive, cur.seq1Range.start);
        if (a.countLinesIn(gap) > 5 || gap.length > 500) return false;
        const gapText = a.getText(gap).trim();
        if (gapText.length > 20 || gapText.split(/\r\n|\r|\n/).length > 1) return false;
        const max = 130;
        const cap = (v: number) => Math.min(v, max);
        const size = (d: SequenceDiff) =>
          Math.pow(
            Math.pow(cap(a.countLinesIn(d.seq1Range) * 40 + d.seq1Range.length), 1.5)
            + Math.pow(cap(b.countLinesIn(d.seq2Range) * 40 + d.seq2Range.length), 1.5),
            1.5,
          );
        return size(before) + size(after) > ((max ** 1.5) ** 1.5) * 1.3;
      };
      if (shouldJoin(last, cur)) {
        changed = true;
        next[next.length - 1] = next[next.length - 1].join(cur);
      } else {
        next.push(cur);
      }
    }
    result = next;
  } while (counter++ < 10 && changed);

  const out: SequenceDiff[] = [];
  for (let i = 0; i < result.length; i++) {
    const prev = i === 0 ? undefined : result[i - 1];
    const cur = result[i];
    const next = i + 1 === result.length ? undefined : result[i + 1];
    let widened = cur;
    const shouldMarkAsChanged = (text: string) =>
      text.length > 0 && text.trim().length <= 3 && cur.seq1Range.length + cur.seq2Range.length > 100;
    const full = a.extendToFullLines(cur.seq1Range);
    const prefix = a.getText(new OffsetRange(full.start, cur.seq1Range.start));
    if (shouldMarkAsChanged(prefix)) widened = widened.deltaStart(-prefix.length);
    const suffix = a.getText(new OffsetRange(cur.seq1Range.endExclusive, full.endExclusive));
    if (shouldMarkAsChanged(suffix)) widened = widened.deltaEnd(suffix.length);
    const available = SequenceDiff.fromOffsetPairs(
      prev ? prev.getEndExclusives() : OffsetPair.zero,
      next ? next.getStarts() : OffsetPair.max,
    );
    const clipped = widened.intersect(available);
    if (!clipped) continue;
    if (out.length > 0 && clipped.getStarts().equals(out[out.length - 1].getEndExclusives())) {
      out[out.length - 1] = out[out.length - 1].join(clipped);
    } else {
      out.push(clipped);
    }
  }
  return out;
}

/** VS Code's refineDiff: the character changes between two blocks of lines. */
function refineBlock(a: CharSequence, b: CharSequence, budget: WordDiffBudget): SequenceDiff[] | null {
  if (budget.steps <= 0) return null;
  let diffs: SequenceDiff[] | null;
  if (a.length + b.length < 500) {
    budget.steps -= a.length * b.length;
    diffs = dynamicProgrammingDiff(a, b);
  } else {
    diffs = myersDiff(a, b, budget);
    if (!diffs) return null;
  }
  diffs = optimizeSequenceDiffs(a, b, diffs);
  diffs = extendDiffsToEntireWordIfAppropriate(a, b, diffs);
  diffs = removeShortMatches(diffs);
  diffs = removeVeryShortMatchingTextBetweenLongDiffs(a, b, diffs);
  return diffs;
}

// ── Mapping back to lines ───────────────────────────────────────────────

/** Spreads sequence ranges over the block's lines (keyed by position in the block). */
function toLineMarks(seq: CharSequence, ranges: OffsetRange[]): LineMarks[] {
  const marks: LineMarks[] = seq.lineStarts.map(() => ({ full: false, ranges: [] }));
  for (const r of ranges) {
    for (let k = 0; k < seq.lineStarts.length; k++) {
      const start = seq.lineStarts[k];
      const len = seq.lineLengths[k];
      const lead = seq.leading[k];
      if (r.isEmpty) {
        if (r.start >= start && r.start <= start + len) {
          const local = r.start - start;
          const col = local === 0 ? 0 : local + lead;
          marks[k].ranges.push({ start: col, end: col });
          break;
        }
        continue;
      }
      // Line k spans its text and its line feed.
      const s = Math.max(r.start, start);
      const e = Math.min(r.endExclusive, start + len + 1);
      if (s >= e) continue;
      if (s === start && e === start + len + 1) {
        marks[k].full = true;
      } else if (s - start < len) {
        marks[k].ranges.push({ start: s - start + lead, end: Math.min(e - start, len) + lead });
      }
    }
  }
  return marks;
}

/**
 * Inner-change marks for one block of deleted lines replaced by added lines
 * (either side may be empty). Null when the block is too large to refine or
 * the budget runs out.
 */
export function diffBlock(
  oldLines: readonly string[],
  newLines: readonly string[],
  budget: WordDiffBudget = createWordDiffBudget(),
): { old: LineMarks[]; new: LineMarks[] } | null {
  const a = new CharSequence(oldLines);
  const b = new CharSequence(newLines);
  if (a.length + b.length > MAX_BLOCK_CHARS) return null;
  const diffs = refineBlock(a, b, budget);
  if (!diffs) return null;
  return {
    old: snapToCodePoints(oldLines, toLineMarks(a, diffs.map((d) => d.seq1Range))),
    new: snapToCodePoints(newLines, toLineMarks(b, diffs.map((d) => d.seq2Range))),
  };
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/**
 * Widens each range to whole code points. The diff compares UTF-16 units, so
 * two emoji that share a high surrogate (😀, 😃) differ only in the low one;
 * a mark around just that half splits the pair into two lone surrogates,
 * which render as replacement glyphs.
 */
function snapToCodePoints(lines: readonly string[], marks: LineMarks[]): LineMarks[] {
  marks.forEach((m, k) => {
    const line = lines[k];
    // Inside a pair: between its high and low surrogate.
    const splits = (at: number) => at > 0 && isLow(line.charCodeAt(at)) && isHigh(line.charCodeAt(at - 1));
    for (const r of m.ranges) {
      const empty = r.start === r.end;
      if (splits(r.start)) r.start--;
      if (empty) r.end = r.start;
      else if (splits(r.end)) r.end++;
    }
  });
  return marks;
}

/**
 * Inner-change marks for every changed line of a hunk, keyed by line index.
 * Each run of changed lines between context lines is one block, as VS Code
 * refines one line-level change at a time.
 */
export function hunkWordRanges(
  lines: ReadonlyArray<{ type: 'context' | 'add' | 'delete'; content: string }>,
  budget: WordDiffBudget = createWordDiffBudget(),
): Map<number, LineMarks> {
  const out = new Map<number, LineMarks>();
  let i = 0;
  while (i < lines.length) {
    if (lines[i].type === 'context') {
      i++;
      continue;
    }
    const deleted: number[] = [];
    const added: number[] = [];
    while (i < lines.length && lines[i].type !== 'context') {
      (lines[i].type === 'delete' ? deleted : added).push(i);
      i++;
    }
    const result = diffBlock(deleted.map((k) => lines[k].content), added.map((k) => lines[k].content), budget);
    if (!result) continue;
    const put = (indices: number[], marks: LineMarks[]) => {
      indices.forEach((idx, k) => {
        if (marks[k].full || marks[k].ranges.length) out.set(idx, marks[k]);
      });
    };
    put(deleted, result.old);
    put(added, result.new);
  }
  return out;
}

/**
 * Wraps the text at `ranges` of a rendered line in `<span class="className">`;
 * an empty range becomes a zero-width `<span class="className word-empty">`.
 * `html` is a line as the highlighter renders it: escaped text, optionally in
 * flat `<span style>` tokens. Offsets count characters of the unescaped text,
 * so an entity counts as one. A mark is closed before and reopened after every
 * tag it crosses, keeping the markup well nested.
 */
export function markRanges(html: string, ranges: readonly CharRange[], className: string): string {
  if (ranges.length === 0) return html;
  const sorted = [...ranges].sort((x, y) => x.start - y.start || x.end - y.end);
  const spans = sorted.filter((r) => r.end > r.start);
  const points = sorted.filter((r) => r.end === r.start).map((r) => r.start);
  const open = `<span class="${className}">`;
  const close = '</span>';
  const point = `<span class="${className} word-empty"></span>`;
  let out = '';
  let pos = 0; // offset into the unescaped text
  let r = 0;
  let p = 0;
  let inMark = false;
  let i = 0;
  const emitPoints = () => {
    while (p < points.length && points[p] <= pos) {
      if (points[p] === pos) out += inMark ? close + point + open : point;
      p++;
    }
  };
  while (i < html.length) {
    if (html[i] === '<') {
      const tagEnd = html.indexOf('>', i);
      const end = tagEnd === -1 ? html.length : tagEnd + 1;
      out += inMark ? close + html.slice(i, end) + open : html.slice(i, end);
      i = end;
      continue;
    }
    while (r < spans.length && spans[r].end <= pos) r++;
    const want = r < spans.length && spans[r].start <= pos && pos < spans[r].end;
    if (want !== inMark) {
      out += want ? open : close;
      inMark = want;
    }
    emitPoints();
    let ch = html[i];
    if (ch === '&') {
      const semi = html.indexOf(';', i);
      if (semi !== -1 && semi - i <= 8) ch = html.slice(i, semi + 1);
    }
    out += ch;
    i += ch.length;
    pos++;
  }
  if (inMark) out += close;
  inMark = false;
  emitPoints();
  // Drop marks left empty where a tag followed the mark's last character.
  return out.split(open + close).join('');
}
