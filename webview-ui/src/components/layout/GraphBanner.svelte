<script lang="ts">
  import type { Snippet } from 'svelte';
  import { bannerSlide } from '../../lib/banner-slide';
  import { t } from '../../lib/i18n/index.svelte';

  // Says what the graph shows other than its usual self, and ends it: a pinned
  // commit, a file's history.

  interface Props {
    icon: 'pin' | 'history';
    text: string;
    onClear: () => void;
    /** What goes before the Clear button. */
    children?: Snippet;
  }

  let { icon, text, onClear, children }: Props = $props();
</script>

<div class="graph-banner banner-card" transition:bannerSlide>
  <i class="codicon codicon-{icon} banner-icon"></i>
  <span class="banner-text" title={text}>{text}</span>
  {@render children?.()}
  <button class="banner-btn banner-clear" onclick={onClear}>{t('graph.clearPinned')}</button>
</div>

<style>
  .graph-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    background: color-mix(in srgb, var(--vscode-focusBorder, #007fd4) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--vscode-focusBorder, #007fd4) 30%, transparent);
    color: var(--text-primary);
  }

  .banner-icon {
    color: var(--vscode-focusBorder, #007fd4);
    font-size: 14px;
    flex-shrink: 0;
  }

  .banner-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .banner-clear {
    flex-shrink: 0;
  }
</style>
