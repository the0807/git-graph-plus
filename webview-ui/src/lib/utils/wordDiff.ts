/*
 * Character-level ("inner") changes of a diff, computed the way VS Code's diff
 * editor computes them, so the marks match what users see there. Ported from
 * VS Code (MIT License, Copyright (c) Microsoft Corporation):
 * src/vs/editor/common/diff/defaultLinesDiffComputer/ (refineDiff, the
 * dynamic-programming and Myers algorithms, LinesSliceCharSequence and the
 * heuristic sequence optimizations), with whitespace trimmed per line as in
 * the editor's default (diffEditor.ignoreTrimWhitespace).
 */

import type { CharRange } from './mark-ranges';
import { createWordDiffBudget, dynamicProgrammingDiff, myersDiff, type WordDiffBudget } from './word-diff-algorithms';
import {
  extendDiffsToEntireWordIfAppropriate, optimizeSequenceDiffs, removeShortMatches, removeVeryShortMatchingTextBetweenLongDiffs,
} from './word-diff-heuristics';
import type { OffsetRange, SequenceDiff } from './word-diff-ranges';
import { CharSequence } from './word-diff-sequence';

/** The marks of one diff line: the whole line, or spans inside it. */
export interface LineMarks {
  full: boolean;
  ranges: CharRange[];
}

// Past this many characters in a change block, show the line colour only.
const MAX_BLOCK_CHARS = 20_000;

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
