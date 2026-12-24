<script lang="ts">
  import { bannerSlide } from '../../lib/banner-slide';
  import { t } from '../../lib/i18n/index.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';

  // Shown while the graph is only the part around one commit ("Show in Graph").

  interface Props {
    hash: string;
    onClear: () => void;
  }

  let { hash, onClear }: Props = $props();
</script>

<div class="pinned-banner banner-card" transition:bannerSlide>
  <i class="codicon codicon-pin pinned-icon"></i>
  <span class="pinned-text">{t('graph.pinnedBanner', { hash: shortHash(hash) })}</span>
  <button class="banner-btn pinned-clear" onclick={onClear}>{t('graph.clearPinned')}</button>
</div>

<style>
  /* ---- Pinned-commit banner (reflog "Show in Graph") ---- */
  .pinned-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    background: color-mix(in srgb, var(--vscode-focusBorder, #007fd4) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--vscode-focusBorder, #007fd4) 30%, transparent);
    color: var(--text-primary);
  }

  .pinned-icon {
    color: var(--vscode-focusBorder, #007fd4);
    font-size: 14px;
    flex-shrink: 0;
  }

  .pinned-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pinned-clear {
    flex-shrink: 0;
  }
</style>
