<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';
  import type { LoadedImage } from '../../lib/utils/image-pair.svelte';

  interface Props {
    label: string;
    image: LoadedImage;
  }

  let { label, image }: Props = $props();

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
</script>

<div class="sbs-panel">
  <div class="sbs-label">{label}</div>
  {#if image.url}
    <div class="sbs-image-wrapper motion-content">
      <img src={image.url} alt={label} class="diff-image" />
      {#if image.info}
        <div class="image-info">{t('imageDiff.dimensions', { width: image.info.width, height: image.info.height, size: formatBytes(image.info.bytes) })}</div>
      {/if}
    </div>
  {:else if image.url === undefined}
    <div class="no-image motion-wait">{t('common.loading')}</div>
  {:else}
    <div class="no-image">{t('imageDiff.noImage')}</div>
  {/if}
</div>

<style>
  .sbs-panel {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .sbs-image-wrapper {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 0;
    max-width: 100%;
  }

  .sbs-label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    margin-bottom: 0.4rem;
    font-weight: 600;
  }

  .image-info {
    margin-top: 0.4rem;
    padding: 0.3rem 0.8rem;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    background: var(--fill);
    border-radius: var(--radius-small);
  }

  .diff-image {
    max-width: 100%;
    max-height: 40rem;
    object-fit: contain;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--checkerboard);
  }

  .no-image {
    padding: 4rem;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    border: 1px dashed var(--border-color);
    border-radius: var(--radius-control);
  }
</style>
