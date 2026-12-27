<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import type { DiffBlock } from '../../lib/diff-blocks';
  import { BlockState, type BlocksInView } from '../../lib/utils/blocks-in-view.svelte';

  // Some rows of a hunk, drawn only near the view. The first ones of a hunk
  // have its header above them, or room for one that is drawn elsewhere.

  interface Props {
    block: DiffBlock;
    inView: BlocksInView;
    header?: Snippet;
    rows: Snippet<[DiffBlock]>;
  }

  let { block, inView, header, rows }: Props = $props();
  const state = new BlockState(untrack(() => block.first));
</script>

<div
  class="diff-rows"
  use:inView.track={state}
  class:with-header={block.start === 0}
  style:--rows={block.end - block.start}
>
  {#if state.drawn}
    {#if block.start === 0}
      {#if header}{@render header()}{:else}<div class="header-room"></div>{/if}
    {/if}
    {@render rows(block)}
  {/if}
</div>

<style>
  /* The same whether the rows are drawn or not. */
  .diff-rows {
    height: calc(var(--rows) * var(--diff-line-height));
  }

  .diff-rows.with-header {
    height: calc(var(--diff-header-height) + var(--rows) * var(--diff-line-height));
  }

  .header-room {
    height: var(--diff-header-height);
  }
</style>
