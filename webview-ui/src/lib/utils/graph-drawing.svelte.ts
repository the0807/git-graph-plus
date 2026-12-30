import { buildPathD, pointsInRows } from '../graph-path';
import { buildPathChunks, linksSortedByStart, rowHeight, visibleLinks as linksInView, visiblePathIndices, xScale } from '../graph-viewport';
import { commitStore } from '../stores/commits.svelte';
import { uiStore } from '../stores/ui.svelte';

const CUT_ROWS = 32;

/** The lines and dots of the rows on screen. */
export class GraphDrawing {
  // Rebuilt only when the paths change; a scroll frame then visits only the
  // chunks on screen instead of scanning every path of a long history.
  private readonly chunks = $derived(buildPathChunks(commitStore.paths));

  // The rows the lines are drawn for: those on screen, to the next CUT_ROWS, so
  // that a scroll draws the lines again only once in as many rows.
  private readonly from = $derived.by(() => Math.floor(this.range().start / CUT_ROWS) * CUT_ROWS);
  private readonly to = $derived.by(() => (Math.floor(this.range().end / CUT_ROWS) + 1) * CUT_ROWS);

  // Cut to those rows: in a repository with hundreds of branches side by side,
  // whole lines are megabytes of path that the browser goes through every frame.
  readonly paths = $derived.by(() => {
    const { from, to } = this;
    const x = xScale(), y = rowHeight();
    return visiblePathIndices(this.chunks, from, to).flatMap(i => {
      const { points, color, colorOverride, unreachable } = commitStore.paths[i];
      const cut = pointsInRows(points, from, to);
      return cut ? [{ color, colorOverride, unreachable, d: buildPathD(points, uiStore.graphStyle, x, y, cut.first, cut.last) }] : [];
    });
  });

  private readonly linksSorted = $derived(linksSortedByStart(commitStore.links));
  readonly links = $derived.by(() => linksInView(commitStore.links, this.linksSorted, this.range().start, this.range().end));
  // Dots are pushed 1:1 in commit order by the graph builder (dot[i].center.y === i + 0.5),
  // so slicing by [range.start, range.end) is equivalent to the previous y-range filter.
  readonly dots = $derived.by(() => commitStore.dots.slice(this.range().start, this.range().end));

  constructor(private readonly range: () => { start: number; end: number }) {}
}
