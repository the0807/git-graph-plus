import { buildPathD } from '../graph-path';
import { buildPathChunks, linksSortedByStart, rowHeight, visibleLinks as linksInView, visiblePathIndices, xScale } from '../graph-viewport';
import { commitStore } from '../stores/commits.svelte';
import { uiStore } from '../stores/ui.svelte';

/** The lines and dots of the rows on screen. */
export class GraphDrawing {
  // Rebuilt only when the paths change; a scroll frame then visits only the
  // chunks on screen instead of scanning every path of a long history.
  private readonly chunks = $derived(buildPathChunks(commitStore.paths));

  // Path geometry doesn't change with what is on screen. Precompute the SVG "d"
  // string once per path (on a change of data or font size) so scrolling never
  // rebuilds them.
  private readonly ds = $derived(commitStore.paths.map(p => buildPathD(p.points, uiStore.graphStyle, xScale(), rowHeight())));

  readonly paths = $derived.by(() => visiblePathIndices(this.chunks, this.range().start, this.range().end).map(i => {
    const p = commitStore.paths[i];
    return { color: p.color, colorOverride: p.colorOverride, unreachable: p.unreachable, d: this.ds[i] };
  }));

  private readonly linksSorted = $derived(linksSortedByStart(commitStore.links));
  readonly links = $derived.by(() => linksInView(commitStore.links, this.linksSorted, this.range().start, this.range().end));
  // Dots are pushed 1:1 in commit order by the graph builder (dot[i].center.y === i + 0.5),
  // so slicing by [range.start, range.end) is equivalent to the previous y-range filter.
  readonly dots = $derived.by(() => commitStore.dots.slice(this.range().start, this.range().end));

  constructor(private readonly range: () => { start: number; end: number }) {}
}
