<script lang="ts">
  import { hunkLabel } from '../../lib/diff-hunk-lines';
  import { t } from '../../lib/i18n/index.svelte';
  import type { DiffRendering } from '../../lib/utils/diff-rendering.svelte';
  import { sideSegments, type SideBySideRow } from '../../lib/utils/sideBySide';
  import DiffHunkHeader from './DiffHunkHeader.svelte';

  // One side of the side-by-side view. Each hunk has a header bar like inline:
  // the label (both sides' ranges) and the Reverse Hunk button sit in the left
  // pane, and the right pane's bar is blank, so the two read as one bar across
  // the panes and the rows stay aligned. Right-clicking any line, context line,
  // or empty placeholder row still offers Reverse Hunk via the hunk's handler.

  interface Props {
    side: 'left' | 'right';
    /** Each hunk's rows, paired with the other side's. */
    rows: SideBySideRow[][];
    rendering: DiffRendering;
    /** Whether a hunk can be reversed. */
    reversible: (hunkIdx: number) => boolean;
    onReverseHunk: (hunkIdx: number) => void;
    onHunkMenu: (e: MouseEvent, hunkIdx: number) => void;
    /** The hunk under the cursor, shared by both panes. */
    hoveredHunk: number | null;
    onscroll: () => void;
    el?: HTMLElement;
  }

  let { side, rows, rendering, reversible, onReverseHunk, onHunkMenu, hoveredHunk = $bindable(), onscroll, el = $bindable() }: Props = $props();
  const left = $derived(side === 'left');
</script>

<div class="sbs-pane sbs-{side}" bind:this={el} {onscroll}>
  <div class="sbs-inner">
    {#each rendering.hunks as hunk, hunkIdx}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="sbs-hunk"
        class:hunk-hover={reversible(hunkIdx) && hoveredHunk === hunkIdx}
        onmouseenter={() => { hoveredHunk = hunkIdx; }}
        onmouseleave={() => { if (hoveredHunk === hunkIdx) hoveredHunk = null; }}
        oncontextmenu={(e) => onHunkMenu(e, hunkIdx)}
      >
        <DiffHunkHeader
          label={left ? hunkLabel(hunk, hunkIdx, true) : undefined}
          onReverseHunk={reversible(hunkIdx) ? () => onReverseHunk(hunkIdx) : undefined}
        />
        {#each sideSegments(rows[hunkIdx], side) as seg}
          {#if seg.kind === 'line'}
            {@const line = hunk.lines[seg.index]}
            <div class="diff-line diff-{line.type}" class:full-change={rendering.isFullChange(hunkIdx, seg.index)}>
              <span class="sbs-gutter">
                <span class="line-num">{(left ? line.oldLineNumber : line.newLineNumber) ?? ''}</span>
                <span class="line-prefix">{left && line.type === 'delete' ? '-' : !left && line.type === 'add' ? '+' : ' '}</span>
              </span>
              <span class="line-content">{@html rendering.lineHtml(hunkIdx, seg.index, line, left ? 'old' : 'new')}{#if line.noNewline}<span class="no-newline">{t('details.noNewline')}</span>{/if}</span>
            </div>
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
      </div>
    {/each}
  </div>
</div>

<style>
  .sbs-hunk {
    position: relative;
  }

  /* SBS hunks carry the same header bar as inline. Only the left pane's bar
     has content, so both get a fixed height to keep the panes' rows aligned. */
  .sbs-hunk {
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

  .sbs-pane .diff-line {
    width: 100%;
  }
</style>
