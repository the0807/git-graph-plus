<script lang="ts">
  import { hunkLabel } from '../../lib/diff-hunk-lines';
  import { t } from '../../lib/i18n/index.svelte';
  import type { DiffLineSelection } from '../../lib/utils/diff-line-selection.svelte';
  import type { DiffRendering } from '../../lib/utils/diff-rendering.svelte';
  import DiffHunkHeader from './DiffHunkHeader.svelte';

  // A diff as one column. Rules for its lines are in FileDiffView, as the
  // side-by-side view has the same ones.

  interface Props {
    rendering: DiffRendering;
    /** Whether a hunk can be reversed. */
    reversible: (hunkIdx: number) => boolean;
    onReverseHunk: (hunkIdx: number) => void;
    selection: DiffLineSelection;
    onReverseLines: () => void;
    onLineMenu: (e: MouseEvent, hunkIdx: number, lineIndex: number) => void;
  }

  let { rendering, reversible, onReverseHunk, selection, onReverseLines, onLineMenu }: Props = $props();
</script>

<div class="diff-content">
  {#each rendering.hunks as hunk, hunkIdx}
    <div class="diff-hunk" class:reversible={reversible(hunkIdx)} class:has-selection={selection.hasChangesIn(hunkIdx)}>
      <DiffHunkHeader
        label={hunkLabel(hunk, hunkIdx)}
        onReverseHunk={reversible(hunkIdx) ? () => onReverseHunk(hunkIdx) : undefined}
        selectedCount={reversible(hunkIdx) && selection.hasChangesIn(hunkIdx) ? selection.changed.length : 0}
        {onReverseLines}
      />
      {#each hunk.lines as line, lineIndex}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="diff-line diff-{line.type}" class:full-change={rendering.isFullChange(hunkIdx, lineIndex)} class:line-selected={selection.has(hunkIdx, lineIndex)} oncontextmenu={(e) => onLineMenu(e, hunkIdx, lineIndex)}>
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span
            class="line-gutter"
            onmousedown={(e) => selection.start(e, hunkIdx, lineIndex)}
            onmouseenter={() => selection.extend(hunkIdx, lineIndex)}
          >
            <span class="line-num old">{line.oldLineNumber ?? ''}</span>
            <span class="line-num new">{line.newLineNumber ?? ''}</span>
            <span class="line-prefix">{line.type === 'add' ? '+' : line.type === 'delete' ? '-' : ' '}</span>
          </span>
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span class="line-content" onmousedown={(e) => { if (e.button === 0) selection.clear(); }}>{@html rendering.lineHtml(hunkIdx, lineIndex, line, line.type === 'delete' ? 'old' : 'new')}{#if line.noNewline}<span class="no-newline">{t('details.noNewline')}</span>{/if}</span>
        </div>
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

  /* Inline gutter (line numbers + prefix) is the drag handle for line-selection.
     Suppress native text selection here so dragging selects whole lines instead. */
  .line-gutter {
    display: flex;
    flex-shrink: 0;
    user-select: none;
    cursor: pointer;
  }

  /* Selected lines get a clear accent that reads over the add/delete tints. */
  .diff-line.line-selected {
    --line-tint: var(--vscode-editor-selectionBackground, rgba(120, 150, 255, 0.25));
    --gutter-tint: var(--line-tint);
    background: var(--line-tint);
  }

  /* The accent bar sits on the gutter, which covers the row's left edge. */
  .diff-line.line-selected .line-gutter {
    box-shadow: inset 3px 0 0 var(--vscode-focusBorder, #4a9eff);
  }
</style>
