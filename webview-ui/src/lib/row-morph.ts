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
  /** Whether a row moves along. One that changed its order doesn't: it goes
   *  from its old place and comes at its new one. */
  keeps(hash: string): boolean;
}

/** What stays of the rows of two graphs, by the old row of each. */
interface KeptRows {
  /** The old row of each commit; the last one, for a commit that is listed twice. */
  place: ReadonlyMap<string, number>;
  /** The old row of each new one, or -1. */
  from: Int32Array;
  /** Marks the old rows that move along. */
  kept: Uint8Array;
}

/** The most rows of both graphs that are in the same order in each: the longest
 *  increasing run of their old places, in n log n for a long history. */
function rowsInOrder(before: readonly string[], after: readonly string[]): KeptRows {
  const place = new Map<string, number>();
  for (let row = 0; row < before.length; row++) place.set(before[row], row);
  const from = new Int32Array(after.length);
  // ends[n]: the row that ends a run of n + 1 rows with the smallest place.
  const ends = new Int32Array(after.length);
  const previous = new Int32Array(after.length);
  let longest = 0;
  for (let i = 0; i < after.length; i++) {
    from[i] = place.get(after[i]) ?? -1;
    if (from[i] < 0) continue;
    let low = 0, high = longest;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (from[ends[middle]] < from[i]) low = middle + 1;
      else high = middle;
    }
    previous[i] = low > 0 ? ends[low - 1] : -1;
    ends[low] = i;
    if (low === longest) longest++;
  }
  const kept = new Uint8Array(before.length);
  for (let i = longest > 0 ? ends[longest - 1] : -1; i >= 0; i = previous[i]) kept[from[i]] = 1;
  return { place, from, kept };
}

export function rowMorph(before: readonly string[], after: readonly string[]): RowMorph {
  const { place, from, kept } = rowsInOrder(before, after);
  const keeps = (hash: string) => kept[place.get(hash) ?? -1] === 1;
  const oldStays = place.size === before.length ? (row: number) => kept[row] === 1 : (row: number) => keeps(before[row]);
  const newStays = (row: number) => kept[from[row]] === 1;
  // For each row, how many rows of the other graph are above it.
  const above = { before: new Int32Array(before.length), after: new Int32Array(after.length) };
  let i = 0, j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && !oldStays(i)) above.before[i++] = j;
    else if (j < after.length && !newStays(j)) above.after[j++] = i;
    else {
      above.before[i] = j;
      above.after[j] = i;
      i++;
      j++;
    }
  }
  const map = (stays: (row: number) => boolean, counts: Int32Array, otherCount: number) => (y: number): number => {
    const row = Math.floor(y / rowHeight());
    if (row < 0) return y;
    if (row >= counts.length) return y + (otherCount - counts.length) * rowHeight();
    // A row that comes or goes has no height there.
    return counts[row] * rowHeight() + (stays(row) ? y - row * rowHeight() : 0);
  };
  return {
    fromOld: map(newStays, above.after, before.length),
    toNew: map(oldStays, above.before, after.length),
    keeps,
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
