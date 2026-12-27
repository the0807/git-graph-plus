<script lang="ts" module>
  import type { DiffLineSelection, DiffSide } from '../../lib/utils/diff-line-selection.svelte';
  import type { DiffRendering } from '../../lib/utils/diff-rendering.svelte';

  /** What every line of a diff has in common. */
  export interface DiffLineHost {
    rendering: DiffRendering;
    selection: DiffLineSelection;
    /** Whether a hunk can be reversed, and so its lines selected. */
    reversible: (hunkIdx: number) => boolean;
    onReverseLines: () => void;
    onLineMenu: (e: MouseEvent, hunkIdx: number, lineIndex?: number) => void;
  }
</script>

<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';
  import type { DiffData } from '../../lib/types';

  // A line of a diff, in the inline view or in a pane of the side-by-side one.
  // Its colours are in FileDiffView.

  interface Props {
    line: DiffData['hunks'][number]['lines'][number];
    hunkIdx: number;
    lineIndex: number;
    /** The pane; none inline. */
    side?: DiffSide;
    host: DiffLineHost;
  }

  let { line, hunkIdx, lineIndex, side, host }: Props = $props();
  const { rendering, selection } = $derived(host);
  const selectable = $derived(host.reversible(hunkIdx));
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="diff-line diff-{line.type}"
  class:full-change={rendering.isFullChange(hunkIdx, lineIndex)}
  class:line-selected={selection.has(hunkIdx, lineIndex)}
  oncontextmenu={(e) => host.onLineMenu(e, hunkIdx, lineIndex)}
  onmouseenter={() => selection.extend(hunkIdx, lineIndex)}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <span
    class={side ? 'sbs-gutter' : 'line-gutter'}
    class:selectable
    title={selectable ? t('file.selectLines') : undefined}
    onmousedown={(e) => selection.start(e, hunkIdx, lineIndex, side)}
  >
    {#if side !== 'right'}<span class="line-num old">{line.oldLineNumber ?? ''}</span>{/if}
    {#if side !== 'left'}<span class="line-num new">{line.newLineNumber ?? ''}</span>{/if}
    <span class="line-prefix">{line.type === 'add' ? '+' : line.type === 'delete' ? '-' : ' '}</span>
  </span>
  <span class="line-content">{@html rendering.lineHtml(hunkIdx, lineIndex, line, side === 'left' || (!side && line.type === 'delete') ? 'old' : 'new')}{#if line.noNewline}<span class="no-newline">{t('details.noNewline')}</span>{/if}</span>
</div>

<style>
  /* The line number is where lines are selected from: not the text, which can
     be selected as text. */
  .line-gutter, .sbs-gutter {
    display: flex;
    flex-shrink: 0;
    user-select: none;
  }

  .selectable { cursor: pointer; }

  /* As a line number in the editor's gutter that is pointed at. */
  .selectable:hover .line-num {
    opacity: 1;
    color: var(--vscode-editorLineNumber-activeForeground, var(--vscode-foreground));
  }
</style>
