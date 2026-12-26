<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { fileHistoryStore } from '../../lib/stores/file-history.svelte';
  import GraphBanner from './GraphBanner.svelte';

  // A file's history in the graph: which file, and stepping through the
  // commits that changed it.

  const commits = $derived(fileHistoryStore.commits);
  const total = $derived(commits ? `${commits.hashes.length}${commits.truncated ? '+' : ''}` : '');
</script>

<GraphBanner icon="history" text={t('graph.fileHistoryBanner', { path: fileHistoryStore.path ?? '' })} onClear={fileHistoryStore.close}>
  {#if commits}
    <span class="history-count" role="status">
      {commits.hashes.length === 0 ? t('graph.noResults') : `${fileHistoryStore.index < 0 ? '-' : fileHistoryStore.index + 1}/${total}`}
    </span>
    <button class="banner-btn" disabled={!fileHistoryStore.canStep(-1)} aria-label={t('graph.fileHistoryNewer')} use:tooltip={t('graph.fileHistoryNewer')} onclick={() => fileHistoryStore.step(-1)}>
      <i class="codicon codicon-chevron-up"></i>
    </button>
    <button class="banner-btn" disabled={!fileHistoryStore.canStep(1)} aria-label={t('graph.fileHistoryOlder')} use:tooltip={t('graph.fileHistoryOlder')} onclick={() => fileHistoryStore.step(1)}>
      <i class="codicon codicon-chevron-down"></i>
    </button>
  {:else}
    <span class="spinner" role="status" aria-label={t('common.loading')}></span>
  {/if}
</GraphBanner>

<style>
  .history-count {
    flex-shrink: 0;
    color: var(--text-secondary);
  }
</style>
