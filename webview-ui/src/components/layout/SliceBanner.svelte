<script lang="ts">
  import { bannerSlide } from '../../lib/banner-slide';
  import { t } from '../../lib/i18n/index.svelte';
  import type { GraphSlice } from '../../lib/types';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';

  // Shown while the graph is only a part of the history: around one commit
  // ("Show in Graph") or a file's history.

  interface Props {
    slice: GraphSlice;
    /** How many commits are shown. */
    count: number;
    onClear: () => void;
  }

  let { slice, count, onClear }: Props = $props();

  const ICONS = { commit: 'pin', file: 'history' } as const;

  const text = $derived.by(() => {
    if (slice.kind === 'commit') return t('graph.pinnedBanner', { hash: shortHash(slice.hash) });
    const shown = slice.truncated ? t('graph.sliceNewest', { count: String(count) }) : t(count === 1 ? 'common.commitCountOne' : 'common.commitCount', { count: String(count) });
    return `${t('graph.fileHistoryBanner', { path: slice.path })} (${shown})`;
  });
</script>

<div class="pinned-banner banner-card" transition:bannerSlide>
  <i class="codicon codicon-{ICONS[slice.kind]} pinned-icon"></i>
  <span class="pinned-text" title={text}>{text}</span>
  <button class="banner-btn pinned-clear" onclick={onClear}>{t('graph.clearPinned')}</button>
</div>

<style>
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
