<script lang="ts">
  import { untrack } from 'svelte';
  import { hunkLabel } from '../../lib/diff-hunk-lines';
  import type { DiffData } from '../../lib/types';
  import { BlockState, type BlocksInView } from '../../lib/utils/blocks-in-view.svelte';
  import DiffHunkHeader from './DiffHunkHeader.svelte';
  import type { DiffLineHost } from './DiffLine.svelte';

  // A hunk's header in the side-by-side view, over both panes: each of them
  // scrolls sideways on its own, so it can't be in one. They leave room for it.

  interface Props {
    hunk: DiffData['hunks'][number];
    hunkIdx: number;
    /** How many rows the hunks above have. */
    rowsAbove: number;
    /** At the top of the diff, so drawn before it is known what is in view. */
    first: boolean;
    host: DiffLineHost;
    inView: BlocksInView;
    onReverseHunk: (hunkIdx: number) => void;
    /** The hunk under the cursor, shared with the panes. */
    hoveredHunk: number | null;
  }

  let { hunk, hunkIdx, rowsAbove, first, host, inView, onReverseHunk, hoveredHunk = $bindable() }: Props = $props();
  const { selection, reversible, onReverseLines, onLineMenu } = $derived(host);
  const state = new BlockState(untrack(() => first));
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="sbs-header"
  class:hunk-hover={reversible(hunkIdx) && hoveredHunk === hunkIdx}
  class:has-selection={selection.hasChangesIn(hunkIdx)}
  style:--hunk={hunkIdx}
  style:--rows-above={rowsAbove}
  use:inView.track={state}
  onmouseenter={() => { hoveredHunk = hunkIdx; }}
  onmouseleave={() => { if (hoveredHunk === hunkIdx) hoveredHunk = null; }}
  oncontextmenu={(e) => onLineMenu(e, hunkIdx)}
>
  {#if state.drawn}
    <DiffHunkHeader
      label={hunkLabel(hunk, hunkIdx, true)}
      onReverseHunk={reversible(hunkIdx) ? () => onReverseHunk(hunkIdx) : undefined}
      selectedCount={selection.hasChangesIn(hunkIdx) ? selection.changed.length : 0}
      {onReverseLines}
    />
  {/if}
</div>

<style>
  /* Below the hunks above, each with its border, header and rows, and the
     border of its own hunk. */
  .sbs-header {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(1px + var(--hunk) * (1px + var(--diff-header-height)) + var(--rows-above) * var(--diff-line-height));
    height: var(--diff-header-height);
    /* Over the panes' line numbers and the outline of a hovered hunk. */
    z-index: 3;
  }

  /* The header's part of that outline (FileDiffView). */
  .sbs-header.hunk-hover::after {
    content: '';
    position: absolute;
    inset: 0;
    border: 1px solid var(--vscode-focusBorder, rgba(120, 120, 255, 0.4));
    border-bottom: none;
    pointer-events: none;
  }
</style>
