/* What makes a character diff readable (heuristicSequenceOptimizations). Ported from VS Code, see wordDiff.ts. */

import { OffsetPair, OffsetRange, SequenceDiff } from './word-diff-ranges';
import type { CharSequence } from './word-diff-sequence';

export function optimizeSequenceDiffs(a: CharSequence, b: CharSequence, diffs: SequenceDiff[]): SequenceDiff[] {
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
export function extendDiffsToEntireWordIfAppropriate(a: CharSequence, b: CharSequence, diffs: SequenceDiff[]): SequenceDiff[] {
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
export function removeShortMatches(diffs: SequenceDiff[]): SequenceDiff[] {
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
export function removeVeryShortMatchingTextBetweenLongDiffs(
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
