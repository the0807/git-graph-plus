import { dotAt } from '../../../../src/git/graph-dots';
import { buildPathD, pointsInRows } from '../graph-path';
import { buildPathChunks, linksSortedByStart, rowHeight, visibleLinks as linksInView, visiblePathIndices, xScale } from '../graph-viewport';
import { commitStore } from '../stores/commits.svelte';
import { uiStore } from '../stores/ui.svelte';
import type { GraphDotData } from '../types';
import { createUnpackedLines } from './unpacked-lines';

const CUT_ROWS = 32;

/** The lines and dots of the rows on screen. */
export class GraphDrawing {
  // Rebuilt only when the paths change; a scroll frame then visits only the
  // chunks on screen instead of scanning every path of a long history.
  private readonly chunks = $derived(commitStore.paths && buildPathChunks(commitStore.paths));
  private readonly lines = $derived(commitStore.paths?.points.split(' ') ?? []);

  private readonly unpack = createUnpackedLines();

  // The rows the lines are drawn for: those on screen, to the next CUT_ROWS, so
  // that a scroll draws the lines again only once in as many rows.
  private readonly from = $derived.by(() => Math.floor(this.range().start / CUT_ROWS) * CUT_ROWS);
  private readonly to = $derived.by(() => (Math.floor(this.range().end / CUT_ROWS) + 1) * CUT_ROWS);

  // Cut to those rows: in a repository with hundreds of branches side by side,
  // whole lines are megabytes of path that the browser goes through every frame.
  readonly paths = $derived.by(() => {
    const { from, to, chunks, lines } = this;
    const packed = commitStore.paths;
    if (!packed || !chunks) return [];
    const x = xScale(), y = rowHeight();
    return [...this.unpack(lines, visiblePathIndices(chunks, from, to))].flatMap(([i, points]) => {
      const cut = pointsInRows(points, from, to);
      return cut ? [{ color: packed.color[i], ...packed.marks[i], d: buildPathD(points, uiStore.graphStyle, x, y, cut.first, cut.last) }] : [];
    });
  });

  private readonly linksSorted = $derived(linksSortedByStart(commitStore.links));
  readonly links = $derived.by(() => linksInView(commitStore.links, this.linksSorted, this.range().start, this.range().end));
  readonly dots = $derived.by(() => {
    const { start, end } = this.range();
    const dots: GraphDotData[] = [];
    for (let row = start; row < end; row++) {
      const dot = dotAt(commitStore.dots, row);
      if (dot) dots.push(dot);
    }
    return dots;
  });

  constructor(private readonly range: () => { start: number; end: number }) {}
}
