<script lang="ts">
  import { widestLines, type DiffBlock } from '../../lib/diff-blocks';
  import { t } from '../../lib/i18n/index.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { DiffData } from '../../lib/types';

  // Makes a diff as wide as its longest line, which may not be drawn: else its
  // width would change on the way through it.

  interface Props {
    lines: Iterable<DiffData['hunks'][number]['lines'][number]>;
    blocks: DiffBlock[][];
    /** The class of a line's gutter in this view. */
    gutter: 'line-gutter' | 'sbs-gutter';
  }

  let { lines, blocks, gutter }: Props = $props();
  // A single block is always drawn: it is as wide as its lines.
  const widest = $derived(blocks.flat().length > 1 ? widestLines(lines, uiStore.tabSize) : []);
</script>

<div class="diff-width" aria-hidden="true">
  {#each widest as line}
    <div class="diff-width-line">
      <span class:line-gutter={gutter === 'line-gutter'} class:sbs-gutter={gutter === 'sbs-gutter'}>
        <span class="line-num"></span>
        {#if gutter === 'line-gutter'}<span class="line-num"></span>{/if}
        <span class="line-prefix"></span>
      </span>
      <span class="line-content">{line.content}{#if line.noNewline}<span class="no-newline">{t('details.noNewline')}</span>{/if}</span>
    </div>
  {/each}
</div>

<style>
  .diff-width {
    height: 0;
    overflow: hidden;
    visibility: hidden;
    user-select: none;
  }

  .diff-width-line {
    display: flex;
    width: max-content;
  }

  .line-gutter, .sbs-gutter {
    display: flex;
    flex-shrink: 0;
  }
</style>
