import type { GraphLinkData, GraphPathData } from './types';
import { scaled, scaledRow } from './ui-scale.svelte';

// Which of a long history's graph paths and links are on screen, without
// scanning all of them on every scroll frame. Rows are graph y units.

/** Height of a commit row, in pixels. */
export const rowHeight = (): number => scaledRow(30);

/** Height of a ref badge in a commit row, in pixels: 20, or what is next to it
 *  and leaves the same whole number of them above and below. */
export const badgeHeight = (): number => rowHeight() - 2 * Math.round((rowHeight() - scaled(20)) / 2);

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
    for (let j = 1; j < points.length; j += 2) {
      const y = points[j];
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

/** Rows rendered above and below the viewport, so lines stay drawn while scrolling. */
export const BUFFER_ROWS = 20;

/** The row range [start, end) to render for a scroll position. */
export function visibleRowRange(scrollTop: number, viewportHeight: number, rowHeight: number, rowCount: number): { start: number; end: number } {
  return {
    start: Math.max(0, Math.floor(scrollTop / rowHeight) - BUFFER_ROWS),
    end: Math.min(rowCount, Math.ceil((scrollTop + viewportHeight) / rowHeight) + BUFFER_ROWS),
  };
}

/** Graph x units (lanes) to pixels. */
export const xScale = (): number => scaled(1.05);

/** The x pixel of a graph column, as the rails and dots are drawn. */
export function laneX(col: number): number {
  return col * xScale();
}

/** Where a row's message starts, right of its lanes. */
export const messageX = (leftMargin: number): number => laneX(leftMargin) + scaled(4);

/** Width always kept for the commit message column, as drawn. */
export const MIN_MESSAGE_WIDTH = 120;

/** The space at the end of the message and before the author. Smaller around the
 *  column of the pipeline icons, which is a gap itself in a row without one. */
export function columnPads(hasStatus: boolean): { message: number; author: number } {
  return { message: scaled(hasStatus ? 4 : 10), author: scaled(hasStatus ? 8 : 10) };
}

export interface GraphColumns {
  /** The graph's full width, every lane included. */
  graphWidth: number;
  /** True once the graph would squeeze the message below its minimum: rows
   *  then scroll sideways instead of clipping lanes (huge repos). */
  horizontalScroll: boolean;
  /** Row width while scrolling sideways, never narrower than the viewport;
   *  0 lets the normal layout decide. */
  contentWidth: number;
  /** Where the messages are to start in the view while scrolling sideways: a
   *  quarter of what the columns at the right leave, the rest is for the message. */
  messageStart: number;
}

/** Lay out the graph column against the message and the right-hand columns. */
export function graphColumns(leftMargins: readonly number[], viewportWidth: number, rightColsWidth: number): GraphColumns {
  let maxMargin = 0;
  for (const m of leftMargins) if (m > maxMargin) maxMargin = m;
  const minMessageWidth = scaled(MIN_MESSAGE_WIDTH);
  const graphWidth = leftMargins.length === 0 ? scaled(30) : Math.ceil(laneX(maxMargin) + scaled(4));
  const maxGraphWidth = Math.max(scaled(120), viewportWidth - rightColsWidth - minMessageWidth);
  const horizontalScroll = graphWidth > maxGraphWidth;
  const room = Math.max(0, viewportWidth - rightColsWidth);
  const messageStart = room / 4;
  // Wide enough to get the messages of the widest rows there too.
  const messageRoom = Math.max(minMessageWidth, room - messageStart);
  return {
    graphWidth,
    horizontalScroll,
    contentWidth: horizontalScroll ? Math.max(graphWidth + messageRoom + rightColsWidth, viewportWidth) : 0,
    messageStart,
  };
}
