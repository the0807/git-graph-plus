<script lang="ts">
  import { onMount } from 'svelte';
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { slideMark } from '../../lib/actions/slide-mark';
  import type { ReverseTarget } from '../../lib/diff-line-menu';
  import { t } from '../../lib/i18n/index.svelte';
  import { imageDiffSides } from '../../lib/image-diff-sides';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { DiffData } from '../../lib/types';
  import { DiffLineSelection } from '../../lib/utils/diff-line-selection.svelte';
  import { DiffRendering, MAX_RENDER_LINES } from '../../lib/utils/diff-rendering.svelte';
  import ImageDiff from '../common/ImageDiff.svelte';
  import DiffInline from './DiffInline.svelte';
  import DiffSideBySide from './DiffSideBySide.svelte';

  interface Props {
    diff: DiffData;
    commitHash?: string;
    // A comparison's refs (ref2 null = the working tree), for a diff that
    // belongs to no single commit. Drives which images an image diff shows.
    compare?: { ref1: string; ref2: string | null };
    stacked?: boolean;
    // Optional commit label shown in the toolbar (used by stacked per-commit sections).
    heading?: string;
    // When provided (committed view only), right-clicking a diff line offers to
    // reverse that whole hunk against the working tree.
    onReverse?: (target: ReverseTarget) => void;
    // When provided (committed view only), the per-hunk header "Reverse Hunk"
    // button reverses that hunk immediately (no context menu).
    onReverseHunk?: (target: { commitHash: string; file: string; hunkIndex: number }) => void;
    // When provided (committed view only), the "Reverse Selected Lines" button
    // reverses just the dragged changed lines of a hunk immediately.
    onReverseLines?: (target: { commitHash: string; file: string; hunkIndex: number; lineIndices: number[] }) => void;
  }

  let { diff, commitHash, compare, stacked = false, heading, onReverse, onReverseHunk, onReverseLines }: Props = $props();

  const imageSides = $derived(
    commitHash ? imageDiffSides({ kind: 'commit', hash: commitHash }, diff.file, diff.oldFile)
      : compare ? imageDiffSides({ kind: 'compare', ...compare }, diff.file, diff.oldFile)
        : null,
  );
  // Whether this diff supports reversing (committed view). Drives both the
  // right-click menu and the per-hunk header reverse affordance. Whole-file
  // additions/deletions reverse too: reversing every line of an added file's
  // hunk removes it, and of a deleted file's hunk restores it (the backend's
  // patch-builder rewrites the whole-file header for partial selections).
  const canReverse = $derived(!!onReverse && !!commitHash);

  const rendering = new DiffRendering(() => diff);
  const reversible = (hunkIdx: number) => canReverse && rendering.isHunkComplete(hunkIdx);
  const selection = new DiffLineSelection(() => diff, reversible);
  $effect(() => {
    void diff;
    selection.clear();
  });

  // Bound to the persisted pref so the choice sticks across files and sessions.
  const diffMode = $derived(uiPrefs.diffMode);

  // Escape clears any active gutter line-selection.
  onMount(() => {
    const onKeydown = (e: KeyboardEvent) => { if (e.key === 'Escape') selection.clear(); };
    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
  });

  function handleLineContextMenu(e: MouseEvent, hunkIndex: number, lineIndex = -1) {
    if (!onReverse || !commitHash) return;                 // not reversible → native menu
    const changed = selection.changed;
    // Only offer "Reverse Selected Lines" when the right-click lands on a line
    // that is part of the active selection; otherwise fall back to whole-hunk.
    const inSelection = selection.has(hunkIndex, lineIndex) && changed.length > 0;
    if (!rendering.isHunkComplete(hunkIndex)) return;              // truncated hunk → don't reverse unseen lines
    e.preventDefault();
    const selectionText = window.getSelection()?.toString() ?? '';
    // Right-clicking the gutter while lines are selected → offer "Copy Lines".
    // Restricted to the SAME hunk that holds the selection so the menu never
    // mixes one hunk's "Copy Lines" with another hunk's "Reverse Hunk".
    const inGutter = !!(e.target as HTMLElement).closest('.line-gutter');
    const hasCopyLines = inGutter && selection.hunkIdx === hunkIndex && selection.size > 0;
    onReverse({
      commitHash,
      file: diff.file,
      hunkIndex,
      selectedLineIndices: inSelection ? changed : undefined,
      selectionText,
      copyLinesText: hasCopyLines ? selection.text() : undefined,
      copyLinesCount: hasCopyLines ? selection.size : undefined,
      x: e.clientX,
      y: e.clientY,
    });
  }

  function reverseHunk(hunkIndex: number) {
    if (!onReverseHunk || !commitHash || !rendering.isHunkComplete(hunkIndex)) return;
    onReverseHunk({ commitHash, file: diff.file, hunkIndex });
  }

  function reverseSelectedLines() {
    const hunkIndex = selection.hunkIdx;
    if (!onReverseLines || !commitHash || hunkIndex === null) return;
    if (!selection.changed.length || !rendering.isHunkComplete(hunkIndex)) return;
    onReverseLines({ commitHash, file: diff.file, hunkIndex, lineIndices: selection.changed });
  }
</script>

<div class="diff-wrapper motion-content" class:stacked style:tab-size={uiStore.tabSize}>
  <div class="diff-toolbar">
    {#if heading}<div class="diff-commit-label" title={heading}>{heading}</div>{/if}
    <div class="diff-toolbar-row">
      <span class="diff-file-name" title={diff.file}>
        {#if diff.file.includes('/')}
          <span class="diff-dir">{diff.file.substring(0, diff.file.lastIndexOf('/') + 1)}</span>
        {/if}
        <span class="diff-base">{diff.file.split('/').pop()}</span>
      </span>
      <div class="segmented pick-one diff-mode-toggle" use:slideMark={diffMode}>
        <button
          class:active={diffMode === 'inline'}
          aria-pressed={diffMode === 'inline'}
          onclick={() => { uiPrefs.setDiffMode('inline'); selection.clear(); }}
        >{t('details.inline')}</button>
        <button
          class:active={diffMode === 'side-by-side'}
          aria-pressed={diffMode === 'side-by-side'}
          onclick={() => { uiPrefs.setDiffMode('side-by-side'); selection.clear(); }}
        >{t('details.sideBySide')}</button>
      </div>
    </div>
  </div>

  <div class="diff-panel" use:fadeOnChange={`${diffMode} ${commitHash} ${diff.file}`}>
    {#if rendering.truncated}
      <div class="diff-truncated-banner">
        <span>{t('details.diffTruncated', { shown: MAX_RENDER_LINES, total: rendering.totalLines })}</span>
        <button onclick={() => { rendering.showFull = true; }}>{t('details.showFullDiff')}</button>
      </div>
    {/if}
    {#if diff.isBinary && diff.isImage && imageSides}
      <ImageDiff before={imageSides.before} after={imageSides.after} />
    {:else if diff.isBinary}
      <div class="diff-empty">{t('details.binaryFile')}</div>
    {:else if diffMode === 'inline'}
      <DiffInline
        {rendering}
        {reversible}
        {selection}
        onReverseHunk={reverseHunk}
        onReverseLines={reverseSelectedLines}
        onLineMenu={handleLineContextMenu}
      />
    {:else}
      <DiffSideBySide {rendering} {reversible} onReverseHunk={reverseHunk} onHunkMenu={handleLineContextMenu} />
    {/if}
  </div>
</div>

<style>
  /* ── Diff panel ── */
  .diff-wrapper {
    /* One diff row's height: the rows and the side-by-side spacer rows that
       stand in for the other side's lines both use it. It grows with a large
       editor font. */
    --diff-line-height: max(20px, calc(var(--vscode-editor-font-size, 12px) * 1.4));
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: var(--vscode-editor-font-size, 12px);
  }

  .diff-panel {
    flex: 1;
    overflow: auto;
  }

  .diff-toolbar {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 4px 12px;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border-color);
    flex-shrink: 0;
    z-index: 5;
  }

  .diff-toolbar-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .diff-mode-toggle { flex-shrink: 0; }

  .diff-file-name {
    font-size: var(--vscode-font-size, 13px);
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    display: flex;
    align-items: baseline;
    gap: 0;
  }

  .diff-dir {
    /* Gives way before the name does. */
    flex-shrink: 1000;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0.55;
    font-weight: normal;
  }

  .diff-base {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 600;
  }

  .diff-mode-toggle button {
    font-size: 0.75em;
  }

  .diff-empty {
    padding: 20px;
    text-align: center;
    color: var(--text-secondary);
  }

  .diff-truncated-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 12px;
    font-size: 12px;
    color: var(--text-secondary);
    background: var(--vscode-editorWidget-background, rgba(128, 128, 128, 0.08));
    border-bottom: 1px solid var(--vscode-editorWidget-border, rgba(128, 128, 128, 0.2));
  }

  .diff-truncated-banner button {
    flex-shrink: 0;
    padding: 2px 10px;
    cursor: pointer;
    color: var(--vscode-button-foreground, #fff);
    background: var(--vscode-button-background, #0e639c);
    border: none;
    border-radius: 2px;
    font-size: 12px;
  }

  .diff-truncated-banner button:hover {
    background: var(--vscode-button-hoverBackground, #1177bb);
  }

  /* ── Stacked mode (multiple FileDiffViews in a scrolling column) ── */
  /* The outer .sections-pane owns the scroll; each FileDiffView must grow to  */
  /* its full content height rather than filling/clipping inside a flex child. */
  .diff-wrapper.stacked {
    flex: none;
    overflow: visible;
  }

  .diff-wrapper.stacked .diff-panel {
    overflow: visible;
  }

  /* The toolbar (commit label + file name) sticks to the top while scrolling  */
  /* through this section's diff. Constrained to the section's own wrapper, so */
  /* the next section's toolbar takes over instead of piling up at the top.    */
  .diff-wrapper.stacked .diff-toolbar {
    position: sticky;
    top: 0;
  }

  .diff-commit-label {
    font-family: var(--vscode-editor-font-family, monospace);
    color: var(--text-secondary);
    font-size: 11px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* ── Lines, the same in the inline and the side-by-side view ── */

  /* Outline the whole hunk on hover so the reverse extent is obvious. Inline only
     when reversible (compare/uncommitted diffs get no misleading hint); side by
     side, the hovered hunk in both panes.
     Drawn as an overlay above the sticky line-number gutter (z-index 1); a
     plain outline on the hunk would be painted under it and lose its left edge. */
  .diff-panel :global(.diff-hunk.reversible:hover::after),
  .diff-panel :global(.sbs-hunk.hunk-hover::after) {
    content: '';
    position: absolute;
    inset: 0;
    border: 1px solid var(--vscode-focusBorder, rgba(120, 120, 255, 0.4));
    pointer-events: none;
    z-index: 2;
  }

  /* SBS: the two panes' halves form one box across the divider, which stands
     in for the inner edges. */
  .diff-panel :global(.sbs-left .sbs-hunk.hunk-hover::after) { border-right: none; }

  .diff-panel :global(.sbs-right .sbs-hunk.hunk-hover::after) { border-left: none; }

  /* --line-tint is the row's add/delete/selection colour, --gutter-tint its
     line number's. As in VS Code, a changed line's gutter has a colour only if
     the theme sets one for it. The gutter paints over an opaque base so code
     scrolled underneath doesn't show through. */
  .diff-panel :global(.diff-line) {
    --line-tint: transparent;
    --gutter-tint: transparent;
    display: flex;
    min-height: var(--diff-line-height);
    line-height: var(--diff-line-height);
  }

  .diff-panel :global(.diff-add) { --line-tint: var(--vscode-diffEditor-insertedLineBackground, rgba(72, 191, 145, 0.15)); --gutter-tint: var(--vscode-diffEditorGutter-insertedLineBackground, transparent); background: var(--line-tint); }

  .diff-panel :global(.diff-delete) { --line-tint: var(--vscode-diffEditor-removedLineBackground, rgba(255, 0, 0, 0.15)); --gutter-tint: var(--vscode-diffEditorGutter-removedLineBackground, transparent); background: var(--line-tint); }

  /* Inner changes, drawn over the line colour (VS Code's diffEditor.inserted/
     removedTextBackground): spans inside a line, a thin bar at an insertion
     point, or the whole row when the entire line changed. The spans come from
     {@html}, so their selectors must be global. */
  .diff-panel :global(.diff-add) { --word-tint: var(--vscode-diffEditor-insertedTextBackground, rgba(156, 204, 44, 0.2)); }

  .diff-panel :global(.diff-delete) { --word-tint: var(--vscode-diffEditor-removedTextBackground, rgba(255, 0, 0, 0.2)); }

  .diff-panel :global(.line-content .word-add),
  .diff-panel :global(.line-content .word-delete) { background: var(--word-tint); }

  /* Where the other side has text and this side has none: a 3px bar the
     height of the row, as VS Code draws its diff-range-empty decoration. It
     takes no width, so the text after it doesn't move. */
  .diff-panel :global(.line-content .word-empty) {
    display: inline-block;
    width: 3px;
    height: var(--diff-line-height);
    margin-right: -3px;
    vertical-align: top;
  }

  .diff-panel :global(.line-content .word-delete.word-empty) {
    margin-left: -1px;
    margin-right: -2px;
  }

  .diff-panel :global(.diff-line.full-change) { background: linear-gradient(var(--word-tint), var(--word-tint)), var(--line-tint); }

  /* Line numbers stay put while the code scrolls horizontally, like the
     editor's gutter: the inline gutter and each SBS pane's gutter (number +
     prefix). */
  .diff-panel :global(.line-gutter),
  .diff-panel :global(.sbs-gutter) {
    position: sticky;
    left: 0;
    z-index: 1;
    background-color: var(--bg-primary);
    background-image: linear-gradient(var(--gutter-tint, transparent), var(--gutter-tint, transparent));
  }

  .diff-panel :global(.line-num) {
    width: 45px;
    flex-shrink: 0;
    text-align: right;
    padding-right: 8px;
    color: var(--text-secondary);
    opacity: 0.5;
    font-size: 0.9em;
    user-select: none;
  }

  .diff-panel :global(.line-prefix) {
    width: 14px;
    flex-shrink: 0;
    text-align: center;
    user-select: none;
  }

  .diff-panel :global(.diff-add .line-prefix) { color: var(--status-success); }

  .diff-panel :global(.diff-delete .line-prefix) { color: var(--status-danger); }

  .diff-panel :global(.line-content) {
    white-space: pre;
    padding-left: 4px;
    padding-right: 24px;
  }

  /* A note about the line, not part of it: left out of copied text. */
  .diff-panel :global(.no-newline) {
    margin-left: 12px;
    font-style: italic;
    font-size: 0.9em;
    color: var(--text-secondary);
    user-select: none;
  }
</style>
