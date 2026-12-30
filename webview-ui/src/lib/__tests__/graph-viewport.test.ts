import { describe, it, expect } from 'vitest';
import { buildPathChunks, visiblePathIndices, linksSortedByStart, visibleLinks, graphColumns, visibleRowRange, BUFFER_ROWS, MIN_MESSAGE_WIDTH, PATH_CHUNK_ROWS } from '../graph-viewport';
import type { GraphLinkData, GraphPathData } from '../types';

const path = (...ys: number[]): GraphPathData => ({ points: ys.flatMap(y => [0, y]), color: 0 });
const link = (sy: number, ey = sy + 0.5): GraphLinkData => ({ start: { x: 0, y: sy }, control: { x: 0, y: sy }, end: { x: 1, y: ey }, color: 0 });

/** What a full scan would find: the paths whose y-span touches [start, end]. */
function scan(paths: GraphPathData[], start: number, end: number): number[] {
  return paths.flatMap((p, i) => {
    if (p.points.length === 0) return [];
    const ys = p.points.filter((_, i) => i % 2 === 1);
    return Math.max(...ys) >= start && Math.min(...ys) <= end ? [i] : [];
  });
}

describe('visiblePathIndices', () => {
  it('finds the paths of the on-screen chunks, in draw order', () => {
    // Rows 130-140 lie in chunk 2 (128-191) only.
    const paths = [path(0, 500), path(10, 20), path(70, 130), path(200, 210), path(0, 1)];
    const idx = visiblePathIndices(buildPathChunks(paths), 130, 140);
    expect(idx).toEqual([0, 2]);
  });

  it('takes a path spanning many chunks only once', () => {
    const idx = visiblePathIndices(buildPathChunks([path(0, PATH_CHUNK_ROWS * 5)]), PATH_CHUNK_ROWS, PATH_CHUNK_ROWS * 3);
    expect(idx).toEqual([0]);
  });

  it('skips a path with no points', () => {
    const chunks = buildPathChunks([path(), path(1, 2)]);
    expect(chunks.firstChunk[0]).toBe(-1);
    expect(visiblePathIndices(chunks, 0, 10)).toEqual([1]);
  });

  it('includes every path a scan of chunk-aligned windows finds', () => {
    const paths = Array.from({ length: 300 }, (_, i) => path(i, i + (i % 7) * 20));
    const chunks = buildPathChunks(paths);
    for (const [start, end] of [[0, 40], [64, 127], [128, 200]]) {
      const found = new Set(visiblePathIndices(chunks, start, end));
      for (const i of scan(paths, start, end)) expect(found.has(i)).toBe(true);
    }
  });
});

describe('visibleLinks', () => {
  const links = Array.from({ length: 100 }, (_, i) => link(i + 0.5));

  it('detects whether links are in commit order', () => {
    expect(linksSortedByStart(links)).toBe(true);
    expect(linksSortedByStart([link(5), link(2)])).toBe(false);
  });

  it('returns the same on-screen links by binary search as by a scan', () => {
    const bySearch = visibleLinks(links, true, 20, 30);
    const byScan = visibleLinks(links, false, 20, 30);
    expect(bySearch).toEqual(byScan);
    expect(bySearch.map(l => l.start.y)).toEqual([19.5, 20.5, 21.5, 22.5, 23.5, 24.5, 25.5, 26.5, 27.5, 28.5, 29.5]);
  });

  it('finds a link drawn upwards into the view', () => {
    expect(visibleLinks([link(12, 9.5)], false, 0, 10)).toHaveLength(1);
  });
});

describe('visibleRowRange', () => {
  it('adds the buffer around the viewport, clamped to the rows', () => {
    expect(visibleRowRange(0, 300, 30, 1000)).toEqual({ start: 0, end: 10 + BUFFER_ROWS });
    expect(visibleRowRange(3000, 300, 30, 1000)).toEqual({ start: 100 - BUFFER_ROWS, end: 110 + BUFFER_ROWS });
    expect(visibleRowRange(3000, 300, 30, 105)).toEqual({ start: 100 - BUFFER_ROWS, end: 105 });
  });
});

describe('graphColumns', () => {
  it('fits a narrow graph without sideways scrolling', () => {
    expect(graphColumns([], 800, 300)).toEqual({ graphWidth: 30, horizontalScroll: false, contentWidth: 0, messageStart: 125 });
    expect(graphColumns([10, 40, 20], 800, 300)).toEqual({ graphWidth: 46, horizontalScroll: false, contentWidth: 0, messageStart: 125 });
  });

  it('scrolls sideways once the graph would squeeze the message', () => {
    const cols = graphColumns([1000], 800, 300);
    expect(cols.horizontalScroll).toBe(true);
    expect(cols.contentWidth).toBe(cols.graphWidth + 375 + 300);
  });

  it.each([1600, 1100, 700])('leaves the widest rows three quarters for the message in a view of %i px', width => {
    const { graphWidth, contentWidth, messageStart } = graphColumns([3000], width, 300);
    expect(messageStart).toBe((width - 300) / 4);
    // Scrolled as far as it goes.
    expect(graphWidth - (contentWidth - width)).toBe(messageStart);
  });

  it('keeps the least width of a message in a very narrow view', () => {
    const cols = graphColumns([1000], 400, 300);
    expect(cols.contentWidth).toBe(cols.graphWidth + MIN_MESSAGE_WIDTH + 300);
  });
});
