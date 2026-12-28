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

/**
 * Myers' O(ND) diff, for blocks too large for the quadratic algorithm. It keeps
 * its state in typed arrays: with a Map per diagonal and an object per run of
 * equal characters, one block took up to 65 ms.
 */
export function myersDiff(a: CharSequence, b: CharSequence, budget: WordDiffBudget): SequenceDiff[] | null {
  if (a.length === 0 || b.length === 0) return trivialDiff(a, b);
  const n = a.length;
  const m = b.length;
  const left = a.elements;
  const right = b.elements;
  const limit = Math.min(MAX_BLOCK_STEPS, budget.steps);
  let steps = 0;

  // By diagonal k = x - y, which stays within -(m + 1) and n + 1: the furthest
  // x reached, and the last run of equal characters on the way there.
  const origin = m + 1;
  const maxX = new Int32Array(n + m + 3);
  const lastRun = new Int32Array(n + m + 3);
  // The runs, by number; 0 is none. `runPrev` is the run before it.
  const runPrev = [0];
  const runX = [0];
  const runY = [0];
  const runLength = [0];
  const addRun = (prev: number, x: number, y: number, length: number) => {
    runPrev.push(prev);
    runX.push(x);
    runY.push(y);
    return runLength.push(length) - 1;
  };

  let start = 0;
  while (start < n && start < m && left[start] === right[start]) start++;
  maxX[origin] = start;
  if (start > 0) lastRun[origin] = addRun(0, 0, 0, start);

  let run: number;
  let d = 0;
  loop: for (;;) {
    d++;
    const lowerBound = -Math.min(d, m + (d % 2));
    const upperBound = Math.min(d, n + (d % 2));
    steps += upperBound - lowerBound + 1;
    if (steps > limit) {
      budget.steps -= steps;
      return null;
    }
    for (let k = lowerBound; k <= upperBound; k += 2) {
      const at = origin + k;
      const fromTop = k === upperBound ? -1 : maxX[at + 1];
      const fromLeft = k === lowerBound ? -1 : maxX[at - 1] + 1;
      const startX = Math.min(Math.max(fromTop, fromLeft), n);
      if (startX - k > m) continue;
      let x = startX;
      let y = startX - k;
      while (x < n && y < m && left[x] === right[y]) {
        x++;
        y++;
      }
      maxX[at] = x;
      run = startX === fromTop ? lastRun[at + 1] : lastRun[at - 1];
      if (x !== startX) run = addRun(run, startX, startX - k, x - startX);
      lastRun[at] = run;
      if (x === n && y === m) break loop;
    }
  }

  budget.steps -= steps;
  const out: SequenceDiff[] = [];
  let lastX = n;
  let lastY = m;
  for (;;) {
    const endX = runX[run] + runLength[run];
    const endY = runY[run] + runLength[run];
    if (endX !== lastX || endY !== lastY) {
      out.push(new SequenceDiff(new OffsetRange(endX, lastX), new OffsetRange(endY, lastY)));
    }
    if (run === 0) break;
    lastX = runX[run];
    lastY = runY[run];
    run = runPrev[run];
  }
  return out.reverse();
}
