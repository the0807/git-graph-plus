<script lang="ts">
  import { diffBlocks } from '../../lib/diff-blocks';
  import type { BlocksInView } from '../../lib/utils/blocks-in-view.svelte';
  import { pairSideBySide } from '../../lib/utils/sideBySide';
  import type { DiffLineHost } from './DiffLine.svelte';
  import DiffSideHeader from './DiffSideHeader.svelte';
  import DiffSidePane from './DiffSidePane.svelte';

  // A diff as two columns, old and new.

  interface Props {
    host: DiffLineHost;
    inView: BlocksInView;
    onReverseHunk: (hunkIdx: number) => void;
  }

  let { host, inView, onReverseHunk }: Props = $props();

  // Modified lines paired on one row, fillers for the rest.
  const rows = $derived(host.rendering.hunks.map(h => pairSideBySide(h.lines)));
  const blocks = $derived(diffBlocks(rows.map(r => r.length)));
  const rowsAbove = $derived.by(() => {
    let above = 0;
    return rows.map(r => (above += r.length) - r.length);
  });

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
  {#each host.rendering.hunks as hunk, hunkIdx}
    <DiffSideHeader {hunk} {hunkIdx} rowsAbove={rowsAbove[hunkIdx]} first={blocks[hunkIdx][0].first} {host} {inView} {onReverseHunk} bind:hoveredHunk />
  {/each}
  <DiffSidePane side="left" {host} {inView} {rows} {blocks} bind:hoveredHunk bind:el={leftEl} onscroll={() => syncScroll(leftEl, rightEl)} />
  <DiffSidePane side="right" {host} {inView} {rows} {blocks} bind:hoveredHunk bind:el={rightEl} onscroll={() => syncScroll(rightEl, leftEl)} />
</div>

<style>
  /* Side-by-side */
  /* Grows to its content inside .diff-panel, the single vertical scroller for */
  /* both panes; each pane scrolls only horizontally.                          */
  .diff-sbs {
    position: relative;
    display: flex;
    min-height: 100%;
    width: 100%;
  }
</style>
