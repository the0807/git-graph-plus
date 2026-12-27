<script lang="ts">
  import { onMount } from 'svelte';
  import { slideMark } from '../../lib/actions/slide-mark';
  import { t } from '../../lib/i18n/index.svelte';
  import type { ImageSide } from '../../lib/image-diff-sides';
  import { ImagePair } from '../../lib/utils/image-pair.svelte';
  import ImageDiffSide from './ImageDiffSide.svelte';
  import ImageOnionSkin from './ImageOnionSkin.svelte';
  import ImageSwipe from './ImageSwipe.svelte';

  interface Props {
    before: ImageSide;
    after: ImageSide;
  }

  let { before, after }: Props = $props();

  const images = new ImagePair();
  onMount(() => images.listen());
  $effect(() => images.load(before, after));

  let mode = $state<'side-by-side' | 'swipe' | 'onion'>('side-by-side');
  let swipePosition = $state(50);
  let onionOpacity = $state(0.5);
  // Swipe and onion skin lay one image over the other: with one side missing
  // there is nothing to compare, so only side by side is offered.
  const comparable = $derived(!!images.before.url && !!images.after.url);
  const shownMode = $derived(comparable ? mode : 'side-by-side');
</script>

<div class="image-diff">
  <div class="image-diff-toolbar pick-one" use:slideMark={shownMode}>
    <button class:active={shownMode === 'side-by-side'} onclick={() => { mode = 'side-by-side'; }}>{t('imageDiff.sideBySide')}</button>
    <button class:active={shownMode === 'swipe'} disabled={!comparable} onclick={() => { mode = 'swipe'; }}>{t('imageDiff.swipe')}</button>
    <button class:active={shownMode === 'onion'} disabled={!comparable} onclick={() => { mode = 'onion'; }}>{t('imageDiff.onionSkin')}</button>
  </div>

  {#if shownMode === 'swipe' && images.before.url && images.after.url}
    <ImageSwipe before={images.before.url} after={images.after.url} bind:position={swipePosition} />
  {:else if shownMode === 'onion' && images.before.url && images.after.url}
    <ImageOnionSkin before={images.before.url} after={images.after.url} bind:opacity={onionOpacity} />
  {:else}
    <div class="sbs-container motion-content">
      <ImageDiffSide label={t('imageDiff.before')} image={images.before} />
      <ImageDiffSide label={t('imageDiff.after')} image={images.after} />
    </div>
  {/if}
</div>

<style>
  .image-diff {
    /* Behind an image, to show where it is transparent. */
    --checkerboard: repeating-conic-gradient(#808080 0% 25%, transparent 0% 50%) 50% / 16px 16px;
    padding: 8px;
  }

  .image-diff-toolbar {
    display: flex;
    gap: 2px;
    margin-bottom: 16px;
    background: rgba(128, 128, 128, 0.15);
    border-radius: 4px;
    padding: 2px;
    width: fit-content;
  }

  .image-diff-toolbar button {
    padding: 3px 10px;
    font-size: 11px;
    border-radius: 3px;
    background: transparent;
    color: var(--text-secondary);
  }

  .image-diff-toolbar button:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .sbs-container {
    display: flex;
    gap: 8px;
  }
</style>
