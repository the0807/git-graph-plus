import type { GraphLinkData, GraphPathData } from './types';

// Which of a long history's graph paths and links are on screen, without
// scanning all of them on every scroll frame. Rows are graph y units.

/** Rows per chunk of the path index. */
export const PATH_CHUNK_ROWS = 64;

/** A row-chunk index over the paths: chunk k lists (in draw order) every path
 *  whose y-span touches rows [k*PATH_CHUNK_ROWS, (k+1)*PATH_CHUNK_ROWS);
 *  firstChunk[i] is path i's first chunk (-1 for a path with no points). */
export interface PathChunks {
  chunks: number[][];
  firstChunk: number[];
}

/** Build the chunk index; rebuild it only when the paths change. */
export function buildPathChunks(paths: readonly GraphPathData[]): PathChunks {
  const chunks: number[][] = [];
  const firstChunk: number[] = new Array(paths.length);
  for (let i = 0; i < paths.length; i++) {
    const points = paths[i].points;
    let minY = Infinity, maxY = -Infinity;
    for (let j = 0; j < points.length; j++) {
      const y = points[j].y;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (!Number.isFinite(minY)) { firstChunk[i] = -1; continue; }
    const c0 = Math.max(0, Math.floor(minY / PATH_CHUNK_ROWS));
    const c1 = Math.max(c0, Math.floor(maxY / PATH_CHUNK_ROWS));
    firstChunk[i] = c0;
    for (let c = c0; c <= c1; c++) (chunks[c] ??= []).push(i);
  }
  return { chunks, firstChunk };
}

/** Indices of the paths touching rows [start, end], in draw order (later
 *  paths draw on top), each once. Visits only the chunks on screen. */
export function visiblePathIndices({ chunks, firstChunk }: PathChunks, start: number, end: number): number[] {
  const c0 = Math.floor(start / PATH_CHUNK_ROWS);
  const c1 = Math.floor(end / PATH_CHUNK_ROWS);
  const indices: number[] = [];
  for (let c = c0; c <= c1; c++) {
    const list = chunks[c];
    if (!list) continue;
    // A path spanning several visited chunks is taken from the first of them only.
    for (const i of list) if (Math.max(firstChunk[i], c0) === c) indices.push(i);
  }
  indices.sort((a, b) => a - b);
  return indices;
}

/** Whether the links are in commit order (start.y non-decreasing), which
 *  lets {@link visibleLinks} binary-search them. Check once per data change. */
export function linksSortedByStart(links: readonly GraphLinkData[]): boolean {
  for (let i = 1; i < links.length; i++) {
    if (links[i].start.y < links[i - 1].start.y) return false;
  }
  return true;
}

function linkInView(link: GraphLinkData, start: number, end: number): boolean {
  const sy = link.start.y, ey = link.end.y;
  return Math.max(sy, ey) >= start && Math.min(sy, ey) <= end;
}

/**
 * The links touching rows [start, end]. Each link spans half a row, so in
 * sorted links the on-screen ones are a contiguous run found by binary
 * search; unsorted links fall back to a scan.
 */
export function visibleLinks(links: readonly GraphLinkData[], sorted: boolean, start: number, end: number): GraphLinkData[] {
  if (!sorted) return links.filter(l => linkInView(l, start, end));
  // First link whose start row could still reach the view (links span < 1 row).
  let lo = 0, hi = links.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (links[mid].start.y < start - 1) lo = mid + 1; else hi = mid;
  }
  const out: GraphLinkData[] = [];
  for (let i = lo; i < links.length && links[i].start.y <= end + 1; i++) {
    if (linkInView(links[i], start, end)) out.push(links[i]);
  }
  return out;
}
