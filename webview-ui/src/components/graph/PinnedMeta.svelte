<script lang="ts">
  import type { GraphClicks } from '../../lib/graph-clicks';
  import { rowStateClasses, type RowStateContext } from '../../lib/graph-row-state';
  import { rowHeight } from '../../lib/graph-viewport';
  import type { Commit } from '../../lib/types';
  import CommitMetaCells from './CommitMetaCells.svelte';

  // The meta columns pinned to the right in horizontal-scroll mode. A direct
  // child of .scroll-content, so its z-index reliably sits above the graph SVG
  // without depending on descendants escaping the rows' stacking context.

  interface Props {
    commits: readonly { commit: Commit; index: number }[];
    rowState: RowStateContext;
    width: number;
    height: number;
    /** The width of the pipeline status column; 0 while there is none. */
    statusWidth: number;
    /** The commit whose row is the graph's tab stop. */
    tabStopHash: string | null;
    clicks: GraphClicks;
    onContextMenu: (e: MouseEvent, commit: Commit) => void;
  }

  let { commits, rowState, width, height, statusWidth, tabStopHash, clicks, onContextMenu }: Props = $props();
</script>

<div
  class="meta-overlay"
  style="height: {height}px; width: {width}px;"
>
  {#each commits as { commit, index } (commit.hash)}
    <!-- Not a row of its own: the commit's row owns these cells (aria-owns). -->
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_no_noninteractive_tabindex -->
    <div
      id="meta-{commit.hash}"
      class={['meta-row', rowStateClasses(commit, rowState)]}
      style="top: {index * rowHeight()}px; height: {rowHeight()}px;"
      tabindex={-1}
      onclick={(e) => clicks.row(commit, e)}
      ondblclick={() => clicks.rowDouble(commit)}
      oncontextmenu={(e) => onContextMenu(e, commit)}
      onkeydown={(e) => clicks.rowKey(e, commit)}
    >
      <CommitMetaCells {commit} {statusWidth} tabStop={tabStopHash === commit.hash} />
    </div>
  {/each}
</div>

<style>
  /* Pinned meta columns. A direct child of .scroll-content with a z-index above the
     graph SVG (3), so it reliably covers the lanes scrolling underneath — no reliance
     on descendants escaping the rows' stacking context. */
  .meta-overlay {
    /* Native sticky pins it to the right edge with zero lag during horizontal
       scroll. margin-left:auto right-aligns it so its static position is the
       right of the content (the frozen-column pattern). */
    position: sticky;
    right: 0;
    margin-left: auto;
    z-index: 6;
  }

  .meta-row {
    position: absolute;
    left: 0;
    right: 0;
    display: flex;
    align-items: center;
    /* Opaque under any theme's color for a state: the graph scrolls beneath. */
    background: linear-gradient(var(--row-tint), var(--row-tint)), var(--bg-primary);
    cursor: pointer;
    user-select: none;
    /* Match the commit row's background transition so the message and the pinned
       author/hash/date highlight in lock-step instead of one snapping early. */
    transition: --row-tint var(--motion-hover);
  }

  /* The overlay's share of a selected row's outline in high contrast. */
  .meta-row.selected {
    --row-tint: var(--bg-selected);
    box-shadow:
      inset 0 1px 0 var(--vscode-contrastActiveBorder, transparent),
      inset 0 -1px 0 var(--vscode-contrastActiveBorder, transparent),
      inset -1px 0 0 var(--vscode-contrastActiveBorder, transparent);
  }

  /* The overlay's share of the right-click highlight border: top, bottom and right
     edges only, so it joins seamlessly with the commit row's outline (which covers
     the message side and left edge) into one box around the whole row — no seam. */
  .meta-row.highlighted:not(.selected) {
    --row-tint: var(--bg-hover);
    box-shadow:
      inset 0 1px 0 var(--vscode-focusBorder, #007fd4),
      inset 0 -1px 0 var(--vscode-focusBorder, #007fd4),
      inset -1px 0 0 var(--vscode-focusBorder, #007fd4);
  }

  /* No focus ring on click/keyboard focus. */
  .meta-row:focus-visible { outline: none; }

  /* Scroll mode: the pinned overlay's share of the jump-origin outline,
     joining the commit row's like .meta-row.highlighted does. */
  .meta-row.jump-origin {
    box-shadow:
      inset 0 1px 0 var(--vscode-focusBorder, #007fd4),
      inset 0 -1px 0 var(--vscode-focusBorder, #007fd4),
      inset -1px 0 0 var(--vscode-focusBorder, #007fd4);
  }

  /* Scroll mode: the pinned overlay's share of the keyboard focus ring, joining
     the commit row's outline like .meta-row.highlighted does. */
  .meta-row.focus-ring {
    box-shadow:
      inset 0 1px 0 var(--vscode-list-focusOutline, var(--vscode-focusBorder, #007fd4)),
      inset 0 -1px 0 var(--vscode-list-focusOutline, var(--vscode-focusBorder, #007fd4)),
      inset -1px 0 0 var(--vscode-list-focusOutline, var(--vscode-focusBorder, #007fd4));
  }

  .meta-row.hovered:not(.selected) { --row-tint: var(--bg-hover); }

  .meta-row.search-current { --row-tint: color-mix(in srgb, var(--vscode-focusBorder, #007fd4) 20%, transparent); }

  .meta-row:is(.compare-base, .compare-active):not(.selected) { --row-tint: color-mix(in srgb, var(--accent) 16%, transparent); }

  .meta-row.bisect-bad,
  .meta-row.bisect-start-bad { --row-tint: color-mix(in srgb, var(--status-danger) 12%, transparent); }

  .meta-row.bisect-start-good { --row-tint: color-mix(in srgb, var(--status-success) 12%, transparent); }

  .meta-row.bisect-culprit { --row-tint: color-mix(in srgb, var(--status-attention) 15%, transparent); }
</style>
