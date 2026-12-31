<script lang="ts">
  import { onDestroy } from 'svelte';
  import { separatorKeyValue } from '../../lib/separator-keys';
  import { trackDrag } from '../../lib/utils/drag';
  import { unscaled } from '../../lib/ui-scale.svelte';

  // The handle between two columns, one of which it makes wider: with the
  // mouse, or with the arrow keys. A double click gives it its default width.

  interface Props {
    /** As drawn at the default font size, like the others. */
    width: number;
    /** Its default width, where that is always the same. */
    initial?: number;
    min: number;
    max: number;
    /** On which side of the handle the column is. */
    column: 'left' | 'right';
    label: string;
    /** The width was settled on. */
    onEnd?: () => void;
    /** In place of `initial`: gives it its default width, and keeps that. */
    onReset?: () => void;
  }

  let { width = $bindable(), initial, min, max, column, label, onEnd = () => {}, onReset }: Props = $props();

  // Ends the drag; set while one is in progress.
  let endResize = $state<(() => void) | null>(null);
  onDestroy(() => endResize?.());

  function startResize(e: MouseEvent) {
    const startWidth = width;
    const sign = column === 'right' ? -1 : 1;
    endResize = trackDrag(e, (dx) => {
      width = Math.min(max, Math.max(min, startWidth + sign * unscaled(dx)));
    }, { cursor: 'col-resize', onEnd: () => { endResize = null; onEnd(); } });
  }

  function reset() {
    if (onReset) { onReset(); return; }
    if (initial === undefined) return;
    width = initial;
    onEnd();
  }

  function handleResizeKey(e: KeyboardEvent) {
    const next = separatorKeyValue(e, {
      value: width, min, max, step: 20, increase: column === 'right' ? 'ArrowLeft' : 'ArrowRight',
    });
    if (next === null) return;
    width = next;
    onEnd();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<div
  class="resize-handle"
  class:handle-left={column === 'right'}
  class:resizing={endResize !== null}
  role="separator"
  tabindex="0"
  aria-orientation="vertical"
  aria-label={label}
  aria-valuenow={width}
  aria-valuemin={min}
  aria-valuemax={max}
  onmousedown={startResize}
  ondblclick={reset}
  onkeydown={handleResizeKey}
></div>

<style>
  .resize-handle {
    width: 0.4rem;
    flex-shrink: 0;
    cursor: col-resize;
    background: transparent;
    border-right: 1px solid var(--border-color);
    transition: background var(--motion-hover);
  }

  .resize-handle.handle-left {
    border-right: none;
    border-left: 1px solid var(--border-color);
  }

  .resize-handle:focus-visible { outline: none; }

  .resize-handle:focus-visible,
  .resize-handle:hover,
  .resize-handle.resizing {
    background: var(--vscode-sash-hoverBorder, rgba(128, 128, 128, 0.4));
  }
</style>
