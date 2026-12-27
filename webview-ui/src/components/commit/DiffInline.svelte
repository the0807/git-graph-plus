<script lang="ts">
  import { diffBlocks } from '../../lib/diff-blocks';
  import { hunkLabel } from '../../lib/diff-hunk-lines';
  import type { BlocksInView } from '../../lib/utils/blocks-in-view.svelte';
  import DiffHunkHeader from './DiffHunkHeader.svelte';
  import DiffLine, { type DiffLineHost } from './DiffLine.svelte';
  import DiffRows from './DiffRows.svelte';
  import DiffWidth from './DiffWidth.svelte';

  // A diff as one column. Rules for its lines are in FileDiffView, as the
  // side-by-side view has the same ones.

  interface Props {
    host: DiffLineHost;
    inView: BlocksInView;
    onReverseHunk: (hunkIdx: number) => void;
  }

  let { host, inView, onReverseHunk }: Props = $props();
  const { rendering, selection, reversible, onReverseLines } = $derived(host);

  const blocks = $derived(diffBlocks(rendering.hunks.map(h => h.lines.length)));
</script>

<div class="diff-content">
  <DiffWidth lines={rendering.hunks.flatMap(h => h.lines)} {blocks} gutter="line-gutter" />
  {#each rendering.hunks as hunk, hunkIdx}
    <div class="diff-hunk" class:reversible={reversible(hunkIdx)} class:has-selection={selection.hasChangesIn(hunkIdx)}>
      {#snippet header()}
        <DiffHunkHeader
          label={hunkLabel(hunk, hunkIdx)}
          onReverseHunk={reversible(hunkIdx) ? () => onReverseHunk(hunkIdx) : undefined}
          selectedCount={reversible(hunkIdx) && selection.hasChangesIn(hunkIdx) ? selection.changed.length : 0}
          {onReverseLines}
        />
      {/snippet}
      {#each blocks[hunkIdx] as block}
        <DiffRows {block} {inView} {header}>
          {#snippet rows({ start, end })}
            {#each hunk.lines.slice(start, end) as line, i}
              <DiffLine {line} {hunkIdx} lineIndex={start + i} {host} />
            {/each}
          {/snippet}
        </DiffRows>
      {/each}
    </div>
  {/each}
</div>

<style>
  .diff-content {
    padding: 0;
    display: flex;
    flex-direction: column;
    min-width: 100%;
    width: max-content;
  }

  /* Each hunk is a grouping container so it can carry a header bar and show a
     hover highlight outlining exactly what "Reverse Hunk" will affect. */
  .diff-hunk {
    position: relative;
    border-top: 1px solid var(--border-color);
  }
</style>
