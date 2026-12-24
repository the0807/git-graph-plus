<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { separatorKeyValue } from '../../lib/separator-keys';
  import { trackDrag } from '../../lib/utils/drag';

  // The files panel is on the left in the tabbed view and on the right in the
  // combined one, where dragging the handle left widens it.

  interface Props {
    /** The files panel's width. */
    width: number;
    combined: boolean;
  }

  let { width = $bindable(), combined }: Props = $props();

  const MIN = 120;
  const MAX = 480;
  // Ends the drag; set while one is in progress.
  let endResize = $state<(() => void) | null>(null);
  onDestroy(() => endResize?.());

  // The files panel is on the left in the tabbed view and on the right in the
  // combined one, where dragging the handle left widens it.
  function startResize(e: MouseEvent) {
    const startWidth = width;
    const sign = combined ? -1 : 1;
    endResize = trackDrag(e, (dx) => {
      width = Math.min(MAX, Math.max(MIN, startWidth + sign * dx));
    }, { cursor: 'col-resize', onEnd: () => { endResize = null; } });
  }

  function handleResizeKey(e: KeyboardEvent) {
    const next = separatorKeyValue(e, {
      value: width, min: MIN, max: MAX, step: 20, increase: combined ? 'ArrowLeft' : 'ArrowRight',
    });
    if (next !== null) width = next;
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<div
  class="resize-handle"
  class:handle-left={combined}
  class:resizing={endResize !== null}
  role="separator"
  tabindex="0"
  aria-orientation="vertical"
  aria-label={t('details.resizeFiles')}
  aria-valuenow={width}
  aria-valuemin={MIN}
  aria-valuemax={MAX}
  onmousedown={startResize}
  onkeydown={handleResizeKey}
></div>

<style>
  .resize-handle {
    width: 4px;
    flex-shrink: 0;
    cursor: col-resize;
    background: transparent;
    border-right: 1px solid var(--border-color);
    transition: background 0.15s;
  }

  /* Combined layout: the handle sits on the files panel's left edge. */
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
