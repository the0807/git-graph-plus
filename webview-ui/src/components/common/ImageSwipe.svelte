<script lang="ts">
  // One image over the other, with a divider to drag.
  import { t } from '../../lib/i18n/index.svelte';

  interface Props {
    /** The two versions, as data URLs. */
    before: string;
    after: string;
    /** Where the divider is, in percent. Kept by the owner across the views. */
    position: number;
  }

  let { before, after, position = $bindable() }: Props = $props();

  let dragging = $state(false);
  let containerEl = $state<HTMLElement | null>(null);

  function handleSwipeMove(e: MouseEvent) {
    if (!dragging || !containerEl) return;
    const rect = containerEl.getBoundingClientRect();
    position = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
  }

  function handleSwipeStart(e: MouseEvent) {
    e.preventDefault();
    dragging = true;
  }

  function handleSwipeEnd() {
    dragging = false;
  }

  // The divider as a slider: the arrow keys move it 5% (1% with Shift),
  // Home and End to the edges.
  function handleSwipeKeydown(e: KeyboardEvent) {
    const step = e.shiftKey ? 1 : 5;
    const next = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? position - step
      : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? position + step
      : e.key === 'Home' ? 0
      : e.key === 'End' ? 100
      : null;
    if (next === null) return;
    e.preventDefault();
    position = Math.max(0, Math.min(100, next));
  }
</script>

<svelte:window onmouseup={handleSwipeEnd} onmousemove={handleSwipeMove} />

<div class="swipe-wrapper motion-content">
  <div class="swipe-inner">
    <div class="swipe-labels">
      <span class="swipe-label-text">{t('imageDiff.before')}</span>
      <span class="swipe-label-text">{t('imageDiff.after')}</span>
    </div>
    <div class="swipe-container" bind:this={containerEl}>
      <img src={after} alt={t('imageDiff.after')} class="swipe-image swipe-new" />
      <div class="swipe-old-clip" style="clip-path: inset(0 {100 - position}% 0 0);">
        <img src={before} alt={t('imageDiff.before')} class="swipe-image" />
      </div>
      <div
        class="swipe-divider"
        style="left: {position}%;"
        onmousedown={handleSwipeStart}
        onkeydown={handleSwipeKeydown}
        role="slider"
        tabindex="0"
        aria-label={t('imageDiff.swipe')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(position)}
      >
        <div class="swipe-handle"></div>
      </div>
    </div>
  </div>
</div>

<style>
  .swipe-wrapper {
    display: flex;
    justify-content: center;
  }

  .swipe-inner {
    display: inline-flex;
    flex-direction: column;
    max-width: 100%;
  }

  .swipe-container {
    position: relative;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--checkerboard);
    cursor: ew-resize;
    user-select: none;
  }

  .swipe-image {
    display: block;
  }

  .swipe-new {
    max-width: 100%;
    max-height: 40rem;
  }

  .swipe-old-clip {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
  }

  .swipe-old-clip .swipe-image {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .swipe-labels {
    display: flex;
    justify-content: space-between;
    margin-bottom: 0.4rem;
  }

  .swipe-label-text {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
  }

  .swipe-divider {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 0.3rem;
    background: var(--vscode-focusBorder, #007fd4);
    cursor: ew-resize;
    z-index: 10;
    transform: translateX(-50%);
  }

  .swipe-handle {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 2rem;
    height: 2rem;
    border-radius: 50%;
    background: var(--vscode-focusBorder, #007fd4);
    border: 2px solid white;
    box-shadow: 0 2px 4px rgba(0,0,0,0.3);
  }
</style>
