/* The characters a word diff compares. Ported from VS Code, see wordDiff.ts. */

import { OffsetRange } from './word-diff-ranges';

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
export class CharSequence {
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
