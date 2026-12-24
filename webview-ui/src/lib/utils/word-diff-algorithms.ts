/* The two ways to diff character sequences. Ported from VS Code, see wordDiff.ts. */

import { OffsetRange, SequenceDiff } from './word-diff-ranges';
import type { CharSequence } from './word-diff-sequence';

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

function trivialDiff(a: CharSequence, b: CharSequence): SequenceDiff[] {
  return [new SequenceDiff(OffsetRange.ofLength(a.length), OffsetRange.ofLength(b.length))];
}

/** LCS by dynamic programming, preferring long runs of equal elements. */
export function dynamicProgrammingDiff(a: CharSequence, b: CharSequence): SequenceDiff[] {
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
export function myersDiff(a: CharSequence, b: CharSequence, budget: WordDiffBudget): SequenceDiff[] | null {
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
