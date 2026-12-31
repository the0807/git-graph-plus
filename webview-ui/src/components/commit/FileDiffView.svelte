<script lang="ts">
  import { onMount } from 'svelte';
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { slideMark } from '../../lib/actions/slide-mark';
  import type { ReverseTarget } from '../../lib/diff-line-menu';
  import { t } from '../../lib/i18n/index.svelte';
  import { imageDiffSides } from '../../lib/image-diff-sides';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { DiffData } from '../../lib/types';
  import { BlocksInView } from '../../lib/utils/blocks-in-view.svelte';
  import { DiffLineSelection } from '../../lib/utils/diff-line-selection.svelte';
  import { DiffRendering } from '../../lib/utils/diff-rendering.svelte';
  import { linesOfDiff } from '../../lib/utils/line-counts';
  import ImageDiff from '../common/ImageDiff.svelte';
  import LineCounts from '../common/LineCounts.svelte';
  import DiffInline from './DiffInline.svelte';
  import type { DiffLineHost } from './DiffLine.svelte';
  import DiffSideBySide from './DiffSideBySide.svelte';

  interface Props {
    diff: DiffData;
    commitHash?: string;
    // A comparison's refs (ref2 null = the working tree), for a diff that
    // belongs to no single commit. Drives which images an image diff shows.
    compare?: { ref1: string; ref2: string | null };
    /** The other worktree whose changes these are: its commit, its row in the graph, and which of the two kinds. */
    worktree?: { head: string; row: string; staged: boolean };
    stacked?: boolean;
    // Optional commit label shown in the toolbar (used by stacked per-commit sections).
    heading?: { hash: string; subject: string };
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

  let { diff, commitHash, compare, worktree, stacked = false, heading, onReverse, onReverseHunk, onReverseLines }: Props = $props();

  const imageSides = $derived(
    commitHash ? imageDiffSides({ kind: 'commit', hash: commitHash }, diff.file, diff.oldFile)
      : compare ? imageDiffSides({ kind: 'compare', ...compare }, diff.file, diff.oldFile)
        : worktree ? imageDiffSides({ kind: 'worktree', ...worktree }, diff.file, diff.oldFile)
          : null,
  );
  // Whether this diff supports reversing (committed view). Drives both the
  // right-click menu and the per-hunk header reverse affordance. Whole-file
  // additions/deletions reverse too: reversing every line of an added file's
  // hunk removes it, and of a deleted file's hunk restores it (the backend's
  // patch-builder rewrites the whole-file header for partial selections).
  const canReverse = $derived(!!onReverse && !!commitHash);

  const rendering = new DiffRendering(() => diff);
  let panel: HTMLElement | undefined = $state();
  const inView = new BlocksInView(() => panel);
  const reversible = () => canReverse;
  const selection = new DiffLineSelection(() => diff, reversible);
  $effect(() => {
    void diff;
    selection.clear();
  });

  const lines = $derived(linesOfDiff(diff));

  // Bound to the persisted pref so the choice sticks across files and sessions.
  const diffMode = $derived(uiPrefs.diffMode);

  // The first Esc only drops the selected lines. On the document, so that it is
  // spent before the app's own Esc, on the window, closes the file.
  onMount(() => {
    const onKeydown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || modalStore.anyOpen || selection.size === 0) return;
      e.preventDefault();
      selection.clear();
    };
    document.addEventListener('keydown', onKeydown);
    return () => document.removeEventListener('keydown', onKeydown);
  });

  function handleLineContextMenu(e: MouseEvent, hunkIndex: number, lineIndex = -1) {
    // Not reversible: the native menu. Or a line had it, and its hunk gets it too.
    if (!onReverse || !commitHash || e.defaultPrevented) return;
    const changed = selection.changed;
    // The selected lines are only offered on one of them, not elsewhere in the
    // hunk (lineIndex is -1 beside the lines).
    const onSelected = selection.has(hunkIndex, lineIndex);
    e.preventDefault();
    inView.drawSelected();
    const selectionText = window.getSelection()?.toString() ?? '';
    onReverse({
      commitHash,
      file: diff.file,
      hunkIndex,
      selectedLineIndices: onSelected && changed.length > 0 ? changed : undefined,
      selectionText,
      copyLinesText: onSelected ? selection.text() : undefined,
      copyLinesCount: onSelected ? selection.size : undefined,
      x: e.clientX,
      y: e.clientY,
    });
  }

  function reverseHunk(hunkIndex: number) {
    if (!onReverseHunk || !commitHash) return;
    onReverseHunk({ commitHash, file: diff.file, hunkIndex });
  }

  function reverseSelectedLines() {
    const hunkIndex = selection.hunkIdx;
    if (!onReverseLines || !commitHash || hunkIndex === null) return;
    if (!selection.changed.length) return;
    onReverseLines({ commitHash, file: diff.file, hunkIndex, lineIndices: selection.changed });
  }

  const host: DiffLineHost = {
    rendering, selection, reversible,
    onReverseLines: reverseSelectedLines, onLineMenu: handleLineContextMenu,
  };
</script>

<div class="diff-wrapper motion-content" class:stacked style:tab-size={uiStore.tabSize}>
  <div class="diff-toolbar">
    {#if heading}
      <div class="diff-commit-label" use:tooltip={ifCut(`${heading.hash} ${heading.subject}`)}><span class="diff-commit-hash">{heading.hash}</span>{heading.subject}</div>
    {/if}
    <div class="diff-toolbar-row">
      <span class="diff-file-name" use:tooltip={ifCut(diff.file)}>
        {#if diff.file.includes('/')}
          <span class="diff-dir">{diff.file.substring(0, diff.file.lastIndexOf('/') + 1)}</span>
        {/if}
        <span class="diff-base">{diff.file.split('/').pop()}</span>
        <span class="diff-lines"><LineCounts {...lines} /></span>
      </span>
      <!-- An image has ways of its own to be compared (ImageDiff). -->
      {#if !diff.isBinary && diff.hunks.length > 0}
        <div class="segmented pick-one diff-mode-toggle" use:slideMark={diffMode}>
          <button
            class:active={diffMode === 'inline'}
            aria-pressed={diffMode === 'inline'}
            onclick={() => { uiPrefs.set({ diffMode: 'inline' }); selection.clear(); }}
          >{t('details.inline')}</button>
          <button
            class:active={diffMode === 'side-by-side'}
            aria-pressed={diffMode === 'side-by-side'}
            onclick={() => { uiPrefs.set({ diffMode: 'side-by-side' }); selection.clear(); }}
          >{t('details.sideBySide')}</button>
        </div>
      {/if}
    </div>
  </div>

  <div class="diff-panel" bind:this={panel} use:fadeOnChange={`${diffMode} ${commitHash} ${diff.file}`}>
    {#if diff.isBinary && diff.isImage && imageSides}
      <ImageDiff before={imageSides.before} after={imageSides.after} />
    {:else if diff.isBinary}
      <div class="diff-empty">{t('details.binaryFile')}</div>
    {:else if diff.hunks.length === 0}
      <!-- Renamed, given another mode, or empty. -->
      <div class="diff-empty">{t('details.noContentChange')}</div>
    {:else if diffMode === 'inline'}
      <DiffInline {host} {inView} onReverseHunk={reverseHunk} />
    {:else}
      <DiffSideBySide {host} {inView} onReverseHunk={reverseHunk} />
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
    /* The bar above a hunk. */
    --diff-header-height: max(24px, calc(var(--vscode-editor-font-size, 12px) * 1.4));
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    font-size: var(--vscode-editor-font-size, 12px);
  }

  .diff-panel {
    /* For the hunks' headers. */
    container-type: inline-size;
    flex: 1;
    overflow: auto;
  }

  .diff-toolbar {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.3rem var(--gutter);
    background: var(--bg-primary);
    border-bottom: 1px solid var(--border-color);
    flex-shrink: 0;
    z-index: 5;
  }

  .diff-toolbar-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.8rem;
  }

  .diff-mode-toggle { flex-shrink: 0; }

  .diff-file-name {
    font-size: var(--text-base);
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
    color: var(--text-secondary);
    font-weight: normal;
  }

  .diff-base {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 600;
  }

  .diff-lines {
    flex-shrink: 0;
    margin-left: 0.8rem;
  }

  .diff-empty {
    font-size: var(--text-base);
    padding: 2rem;
    text-align: center;
    color: var(--text-secondary);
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

  .diff-commit-hash {
    margin-right: 0.8rem;
    font-family: var(--vscode-editor-font-family, monospace);
  }

  .diff-commit-label {
    color: var(--text-secondary);
    font-size: var(--text-xs);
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

  /* The code, and the lines that measure its width (DiffWidth). What is around
     it has the page's font. */
  .diff-panel :global(:is(.diff-line, .diff-width)) {
    font-family: var(--vscode-editor-font-family, monospace);
  }

  /* --line-tint is the row's add/delete/selection colour, --gutter-tint its
     line number's. As in VS Code, a changed line's gutter has a colour only if
     the theme sets one for it. The gutter paints over an opaque base so code
     scrolled underneath doesn't show through. */
  .diff-panel :global(.diff-line) {
    --line-tint: transparent;
    --gutter-tint: transparent;
    --full-tint: transparent;
    --selected-tint: transparent;
    display: flex;
    height: var(--diff-line-height);
    line-height: var(--diff-line-height);
    background: linear-gradient(var(--selected-tint), var(--selected-tint)), linear-gradient(var(--full-tint), var(--full-tint)), var(--line-tint);
  }

  .diff-panel :global(.diff-add) { --line-tint: var(--vscode-diffEditor-insertedLineBackground, rgba(72, 191, 145, 0.15)); --gutter-tint: var(--vscode-diffEditorGutter-insertedLineBackground, transparent); }

  .diff-panel :global(.diff-delete) { --line-tint: var(--vscode-diffEditor-removedLineBackground, rgba(255, 0, 0, 0.15)); --gutter-tint: var(--vscode-diffEditorGutter-removedLineBackground, transparent); }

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
    width: 0.3rem;
    height: var(--diff-line-height);
    margin-right: -0.3rem;
    vertical-align: top;
  }

  .diff-panel :global(.line-content .word-delete.word-empty) {
    margin-left: -1px;
    margin-right: -0.2rem;
  }

  .diff-panel :global(.diff-line.full-change) { --full-tint: var(--word-tint); }

  /* Selected lines keep their own colour: the accent is on their numbers, and
     only a hint of it on the code. */
  .diff-panel :global(.line-selected) { --selected-tint: color-mix(in srgb, var(--vscode-focusBorder, #4a9eff) 10%, transparent); }

  .diff-panel :global(.line-selected .line-gutter),
  .diff-panel :global(.line-selected .sbs-gutter) { --selected-tint: color-mix(in srgb, var(--vscode-focusBorder, #4a9eff) 45%, transparent); }

  /* The bar sits on the gutter, which covers the row's left edge. */
  .diff-panel :global(.line-selected .line-gutter),
  .diff-panel :global(.line-selected .sbs-gutter) { box-shadow: inset 3px 0 0 var(--vscode-focusBorder, #4a9eff); }

  .diff-panel :global(.line-selected .line-num) {
    color: var(--vscode-editorLineNumber-activeForeground, var(--vscode-foreground));
  }

  /* Line numbers stay put while the code scrolls horizontally, like the
     editor's gutter: the inline gutter and each SBS pane's gutter (number +
     prefix). */
  .diff-panel :global(.line-gutter),
  .diff-panel :global(.sbs-gutter) {
    position: sticky;
    left: 0;
    z-index: 1;
    background-color: var(--bg-primary);
    background-image: linear-gradient(var(--selected-tint, transparent), var(--selected-tint, transparent)), linear-gradient(var(--gutter-tint, transparent), var(--gutter-tint, transparent));
  }

  .diff-panel :global(.line-num) {
    width: 4.5rem;
    flex-shrink: 0;
    text-align: right;
    padding-right: 0.8rem;
    color: var(--vscode-editorLineNumber-foreground, var(--text-secondary));
    font-size: 0.9em;
    user-select: none;
  }

  .diff-panel :global(.line-prefix) {
    width: 1.4rem;
    flex-shrink: 0;
    text-align: center;
    user-select: none;
  }

  .diff-panel :global(.diff-add .line-prefix) { color: var(--status-success); }

  .diff-panel :global(.diff-delete .line-prefix) { color: var(--status-danger); }

  .diff-panel :global(.line-content) {
    white-space: pre;
    padding-left: 0.4rem;
    padding-right: 2.4rem;
  }

  /* A note about the line, not part of it: left out of copied text. */
  .diff-panel :global(.no-newline) {
    margin-left: 1.2rem;
    font-family: var(--vscode-font-family, sans-serif);
    font-style: italic;
    font-size: 0.9em;
    color: var(--text-secondary);
    user-select: none;
  }
</style>
