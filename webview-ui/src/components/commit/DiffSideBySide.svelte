<script lang="ts">
  import type { DiffRendering } from '../../lib/utils/diff-rendering.svelte';
  import { pairSideBySide } from '../../lib/utils/sideBySide';
  import DiffSidePane from './DiffSidePane.svelte';

  // A diff as two columns, old and new.

  interface Props {
    rendering: DiffRendering;
    /** Whether a hunk can be reversed. */
    reversible: (hunkIdx: number) => boolean;
    onReverseHunk: (hunkIdx: number) => void;
    onHunkMenu: (e: MouseEvent, hunkIdx: number) => void;
  }

  let props: Props = $props();

  // Modified lines paired on one row, fillers for the rest.
  const rows = $derived(props.rendering.hunks.map(h => pairSideBySide(h.lines)));

  // The hunk currently under the cursor (in either pane), highlighted in both
  // panes so the reverse extent is obvious before right-clicking.
  let hoveredHunk = $state<number | null>(null);

  let leftEl = $state<HTMLElement>();
  let rightEl = $state<HTMLElement>();
  let isSyncing = false;

  // Vertical scroll needs no syncing: both panes sit in one vertical scroller
  // (.diff-panel), so they always move together. Syncing scrollTop between two
  // scrollers from the scroll event lags a frame behind the compositor, which
  // made the panes drift apart while scrolling. Only horizontal scroll is
  // per-pane, and that is mirrored here.
  function syncScroll(from: HTMLElement | undefined, to: HTMLElement | undefined) {
    if (isSyncing || !from || !to) return;
    isSyncing = true;
    to.scrollLeft = from.scrollLeft;
    requestAnimationFrame(() => { isSyncing = false; });
  }
</script>

<div class="diff-sbs">
  <DiffSidePane side="left" {...props} {rows} bind:hoveredHunk bind:el={leftEl} onscroll={() => syncScroll(leftEl, rightEl)} />
  <DiffSidePane side="right" {...props} {rows} bind:hoveredHunk bind:el={rightEl} onscroll={() => syncScroll(rightEl, leftEl)} />
</div>

<style>
  /* Side-by-side */
  /* Grows to its content inside .diff-panel, the single vertical scroller for */
  /* both panes; each pane scrolls only horizontally.                          */
  .diff-sbs {
    display: flex;
    min-height: 100%;
    width: 100%;
  }
</style>
