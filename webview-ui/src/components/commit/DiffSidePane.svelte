<script lang="ts">
  import type { DiffBlock } from '../../lib/diff-blocks';
  import type { BlocksInView } from '../../lib/utils/blocks-in-view.svelte';
  import { sideSegments, type SideBySideRow } from '../../lib/utils/sideBySide';
  import DiffLine, { type DiffLineHost } from './DiffLine.svelte';
  import DiffRows from './DiffRows.svelte';
  import DiffWidth from './DiffWidth.svelte';

  // One side of the side-by-side view, with room for each hunk's header, which
  // lies over both sides (DiffSideHeader). Right-clicking any line or empty
  // placeholder row offers Reverse Hunk via the hunk's handler.

  interface Props {
    side: 'left' | 'right';
    /** Each hunk's rows, paired with the other side's. */
    rows: SideBySideRow[][];
    /** Each hunk's rows in the blocks they are drawn in. */
    blocks: DiffBlock[][];
    host: DiffLineHost;
    inView: BlocksInView;
    /** The hunk under the cursor, shared by both panes. */
    hoveredHunk: number | null;
    onscroll: () => void;
    el?: HTMLElement;
  }

  let { side, rows, blocks, host, inView, hoveredHunk = $bindable(), onscroll, el = $bindable() }: Props = $props();
  const { rendering, reversible } = $derived(host);
  const left = $derived(side === 'left');
  const lines = $derived(rendering.hunks.flatMap(h => h.lines.filter(l => l.type !== (left ? 'add' : 'delete'))));
</script>

<div class="sbs-pane sbs-{side}" bind:this={el} {onscroll}>
  <div class="sbs-inner">
    <DiffWidth {lines} {blocks} gutter="sbs-gutter" />
    {#each rendering.hunks as hunk, hunkIdx}
      {@const hunkRows = rows[hunkIdx]}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="sbs-hunk"
        class:hunk-hover={reversible(hunkIdx) && hoveredHunk === hunkIdx}
        onmouseenter={() => { hoveredHunk = hunkIdx; }}
        onmouseleave={() => { if (hoveredHunk === hunkIdx) hoveredHunk = null; }}
        oncontextmenu={(e) => host.onLineMenu(e, hunkIdx)}
      >
        {#each blocks[hunkIdx] as block}
          <DiffRows {block} {inView}>
            {#snippet rows({ start, end })}
              {#each sideSegments(hunkRows.slice(start, end), side) as seg}
                {#if seg.kind === 'line'}
                  <DiffLine line={hunk.lines[seg.index]} {hunkIdx} lineIndex={seg.index} {side} {host} />
                {:else}
                  <!-- Stands in for the other side's lines: one block per run of them,
                       so the hatching is continuous. Its gutter is an empty one, which
                       covers the hatching scrolled under it as a line's gutter covers code. -->
                  <div class="diff-filler" style="height: calc({seg.rows} * var(--diff-line-height));">
                    <span class="sbs-gutter"><span class="line-num"></span><span class="line-prefix"></span></span>
                    <span class="diff-hatching"></span>
                  </div>
                {/if}
              {/each}
            {/snippet}
          </DiffRows>
        {/each}
      </div>
    {/each}
  </div>
</div>

<style>
  .sbs-hunk {
    position: relative;
    border-top: 1px solid var(--border-color);
  }

  .diff-filler {
    display: flex;
  }

  .diff-hatching {
    flex: 1;
    /* VS Code's diff editor filler: diagonal hatching in diffEditor.diagonalFill. */
    background-image: linear-gradient(-45deg,
      var(--vscode-diffEditor-diagonalFill, rgba(204, 204, 204, 0.2)) 12.5%, transparent 12.5%, transparent 50%,
      var(--vscode-diffEditor-diagonalFill, rgba(204, 204, 204, 0.2)) 50%, var(--vscode-diffEditor-diagonalFill, rgba(204, 204, 204, 0.2)) 62.5%,
      transparent 62.5%, transparent 100%);
    background-size: 8px 8px;
  }

  .sbs-gutter {
    display: flex;
    flex-shrink: 0;
    user-select: none;
  }

  .sbs-pane {
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    background: var(--bg-primary);
  }

  .sbs-inner {
    display: flex;
    flex-direction: column;
    min-width: 100%;
    width: max-content;
    min-height: 100%;
  }

  .sbs-left {
    border-right: 1px solid var(--border-color);
  }

  .sbs-pane :global(.diff-line) {
    width: 100%;
  }
</style>
