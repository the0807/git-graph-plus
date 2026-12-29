import { rowHeight } from './graph-viewport';

/**
 * How the rows of one graph become those of another: rows that go shrink to
 * nothing in their place, rows that come grow, and the rest move along. Every
 * height changes linearly, so a position is known by where it starts and ends.
 */
export interface RowMorph {
  /** Where a y pixel of the new graph starts from, in the old graph. */
  fromOld(y: number): number;
  /** Where a y pixel of the old graph ends up, in the new graph. */
  toNew(y: number): number;
  /** The rows that move along. One that changed its order isn't among them: it
   *  goes from its old place and comes at its new one. */
  kept: ReadonlySet<string>;
}

/** The most rows of both graphs that are in the same order in each: the longest
 *  increasing run of their old places, in n log n for a long history. */
function rowsInOrder(before: readonly string[], after: readonly string[]): Set<string> {
  const place = new Map(before.map((hash, i) => [hash, i]));
  const common = after.filter(hash => place.has(hash));
  const at = common.map(hash => place.get(hash) ?? 0);
  // ends[n]: the row that ends a run of n + 1 rows with the smallest place.
  const ends: number[] = [];
  const previous = new Array<number>(common.length).fill(-1);
  for (let i = 0; i < common.length; i++) {
    let low = 0, high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (at[ends[middle]] < at[i]) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[i] = ends[low - 1];
    ends[low] = i;
  }
  const kept = new Set<string>();
  for (let i = ends.at(-1) ?? -1; i >= 0; i = previous[i]) kept.add(common[i]);
  return kept;
}

export function rowMorph(before: readonly string[], after: readonly string[]): RowMorph {
  const kept = rowsInOrder(before, after);
  // For each row, how many rows of the other graph are above it.
  const above = { before: new Array<number>(before.length), after: new Array<number>(after.length) };
  let i = 0, j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && !kept.has(before[i])) above.before[i++] = j;
    else if (j < after.length && !kept.has(after[j])) above.after[j++] = i;
    else {
      above.before[i] = j;
      above.after[j] = i;
      i++;
      j++;
    }
  }
  const map = (rows: readonly string[], counts: number[], otherCount: number) => (y: number): number => {
    const row = Math.floor(y / rowHeight());
    if (row < 0) return y;
    if (row >= rows.length) return y + (otherCount - rows.length) * rowHeight();
    // A row that comes or goes has no height there.
    return counts[row] * rowHeight() + (kept.has(rows[row]) ? y - row * rowHeight() : 0);
  };
  return {
    fromOld: map(after, above.after, before.length),
    toNew: map(before, above.before, after.length),
    kept,
  };
}

const COMMAND = /([MLQC])([^MLQC]*)/g;
const NUMBER = /-?[\d.]+(?:e-?\d+)?/g;

/** The part of an SVG path (absolute M, L, Q and C, running down the graph)
 *  between two y pixels, as its commands and points: a lane can run through a
 *  long history, of which only some rows are on screen. */
export function clipPath(d: string, top: number, bottom: number): Array<{ command: string; points: Array<[number, number]> }> {
  const out: Array<{ command: string; points: Array<[number, number]> }> = [];
  let last: [number, number] | null = null;
  for (const [, command, args] of d.matchAll(COMMAND)) {
    const n = (args.match(NUMBER) ?? []).map(Number);
    const points: Array<[number, number]> = [];
    for (let k = 0; k + 1 < n.length; k += 2) points.push([n[k], n[k + 1]]);
    const end = points.at(-1);
    if (!end) continue;
    if (last && end[1] >= top) {
      if (out.length === 0) out.push({ command: 'M', points: [last] });
      out.push({ command, points });
      if (end[1] > bottom) break;
    }
    last = end;
  }
  return out;
}

/** A clipped path with every y moved by `y`. */
export function pathWith(clipped: ReturnType<typeof clipPath>, y: (y: number) => number): string {
  return clipped.map(({ command, points }) => `${command} ${points.map(p => `${p[0]} ${y(p[1])}`).join(', ')}`).join(' ');
}

/** Of parts in a line, by where each was and is, those that another one passes
 *  on its way to a place before them. */
export function overtaken(before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>): Set<string> {
  const passed = new Set<string>();
  let last = -Infinity;
  for (const [key] of [...after].sort(([, a], [, b]) => a - b)) {
    const from = before.get(key);
    if (from === undefined) continue;
    if (from < last) passed.add(key);
    last = Math.max(last, from);
  }
  return passed;
}
