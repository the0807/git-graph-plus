<script lang="ts">
  import type { Snippet } from 'svelte';
  import { rowHeight } from '../../lib/graph-viewport';
  import type { GraphDotData } from '../../lib/types';
  import GraphLines from './GraphLines.svelte';

  // The Uncommitted changes row, which stays under the column header while the
  // commits scroll beneath it. It hides the graph there, so it draws its own dot.
  // No line ends in that.

  interface Props {
    dot: GraphDotData | undefined;
    graphWidth: number;
    /** Commits are scrolled beneath it. */
    stuck: boolean;
    /** The width of the view while the graph scrolls sideways, which this doesn't; else 0. */
    viewWidth: number;
    /** Of the columns beneath it, which can be wider than the view. */
    minWidth: string;
    children: Snippet;
  }

  let { dot, graphWidth, stuck, viewWidth, minWidth, children }: Props = $props();
</script>

<div
  class="pinned-row"
  class:stuck
  role="presentation"
  style="height: {rowHeight()}px; min-width: {minWidth};{viewWidth ? ` width: ${viewWidth}px;` : ''}"
>
  {@render children()}
  <GraphLines
    paths={[]}
    links={[]}
    dots={dot ? [dot] : []}
    uncommittedDot={0}
    width={graphWidth}
    height={rowHeight()}
    rowHeight={rowHeight()}
  />
</div>

<style>
  .pinned-row {
    position: sticky;
    top: var(--list-header-height);
    left: 0;
    /* Over all of the graph, and under the header, from where it comes. */
    z-index: 8;
    background: var(--bg-primary);
  }

  .pinned-row.stuck { box-shadow: 0 1px 0 var(--border-color); }
</style>
