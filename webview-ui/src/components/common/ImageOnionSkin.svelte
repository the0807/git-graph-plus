<script lang="ts">
  // One image faded over the other.
  import { t } from '../../lib/i18n/index.svelte';

  interface Props {
    /** The two versions, as data URLs. */
    before: string;
    after: string;
    /** How far the second image shows, 0 to 1. Kept by the owner across the views. */
    opacity: number;
  }

  let { before, after, opacity = $bindable() }: Props = $props();
</script>

<div class="onion-container motion-content">
  <div class="onion-controls">
    <span class="onion-label">{t('imageDiff.before')}</span>
    <input type="range" min="0" max="1" step="0.01" aria-label={t('imageDiff.onionSkin')} bind:value={opacity} />
    <span class="onion-label">{t('imageDiff.after')}</span>
  </div>
  <div class="onion-images">
    <img src={before} alt={t('imageDiff.before')} class="onion-image" />
    <img src={after} alt={t('imageDiff.after')} class="onion-image onion-overlay" style="opacity: {opacity};" />
  </div>
</div>

<style>
  .onion-container {
    text-align: center;
  }

  .onion-controls {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    justify-content: center;
    margin-bottom: 0.8rem;
  }

  .onion-label {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
  }

  .onion-controls input[type="range"] {
    width: 15rem;
    accent-color: var(--accent);
  }

  .onion-images {
    position: relative;
    display: inline-block;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    overflow: hidden;
    background: var(--checkerboard);
  }

  .onion-image {
    display: block;
    max-width: 100%;
    max-height: 40rem;
    object-fit: contain;
  }

  .onion-overlay {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
</style>
