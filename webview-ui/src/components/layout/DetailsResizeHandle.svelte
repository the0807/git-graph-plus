<script lang="ts">
  import { onDestroy } from 'svelte';
  import { separatorKeyValue } from '../../lib/separator-keys';
  import { trackDrag } from '../../lib/utils/drag';

  // Above a panel at the bottom of a view. A double click gives the panel its
  // default height.

  interface Props {
    /** How much of the view the panel takes; null where that isn't set, and it
     *  is as high as it happens to be. */
    ratio: number | null;
    min: number;
    max: number;
    /** What a double click sets. */
    initial: number | null;
    label: string;
    /** Whether a drag is in progress. */
    resizing?: boolean;
    onEnd?: () => void;
  }

  let { ratio = $bindable(), min, max, initial, label, resizing = $bindable(false), onEnd }: Props = $props();

  let handle: HTMLElement | undefined = $state();
  /** What the panel takes where `ratio` doesn't say. */
  let measured = $state(0.5);
  const value = $derived(ratio ?? measured);

  // Draggable resize handle - track active listeners for cleanup
  let resizeCleanup: (() => void) | null = null;

  const viewHeight = () => handle?.parentElement?.clientHeight || window.innerHeight;
  const within = (next: number) => Math.max(min, Math.min(max, next));

  function measure() {
    const panel = handle?.nextElementSibling;
    if (panel instanceof HTMLElement && panel.offsetHeight > 0) measured = within(panel.offsetHeight / viewHeight());
  }

  function startResize(e: MouseEvent) {
    e.preventDefault();
    measure();
    resizing = true;
    const startRatio = value;
    const height = viewHeight();
    resizeCleanup = trackDrag(e, (_dx, dy) => { ratio = within(startRatio - dy / height); }, {
      onEnd: () => {
        resizing = false;
        resizeCleanup = null;
        onEnd?.();
      },
    });
  }

  function handleResizeKey(e: KeyboardEvent) {
    const next = separatorKeyValue(e, { value, min, max, step: 0.05, increase: 'ArrowUp' });
    if (next === null) return;
    ratio = next;
    onEnd?.();
  }

  function reset() {
    ratio = initial;
    onEnd?.();
  }

  onDestroy(() => { resizeCleanup?.(); });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<div
  class="resize-handle-h"
  role="separator"
  tabindex="0"
  bind:this={handle}
  aria-orientation="horizontal"
  aria-label={label}
  aria-valuenow={Math.round(value * 100)}
  aria-valuemin={Math.round(min * 100)}
  aria-valuemax={Math.round(max * 100)}
  onmousedown={startResize}
  onfocus={measure}
  ondblclick={reset}
  onkeydown={handleResizeKey}
>
  <div class="resize-handle-line motion-moves"></div>
</div>

<style>
  .resize-handle-h {
    height: 0.9rem;
    cursor: ns-resize;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
  }

  .resize-handle-line {
    width: 4rem;
    height: 0.3rem;
    border-radius: var(--radius-pill);
    background: var(--fill-strong);
    transition: background var(--motion-hover), width var(--motion-hover);
  }

  .resize-handle-h:focus-visible { outline: none; }

  .resize-handle-h:focus-visible .resize-handle-line,
  .resize-handle-h:hover .resize-handle-line {
    background: var(--vscode-focusBorder, #007fd4);
    width: 7.2rem;
  }
</style>
