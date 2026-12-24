<script lang="ts">
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import type { BisectState } from '../../lib/types';

  interface Props {
    state: BisectState;
    onReset: () => void;
  }

  let { state, onReset }: Props = $props();

  const vscode = getVsCodeApi();

  // The commit on screen, not HEAD: a second click before the banner updates
  // would mark the next commit, which nobody tested yet.
  const tested = $derived(state.phase === 'testing' ? { ref: state.current } : {});

  function markGood() {
    vscode.postMessage({ type: 'bisectGood', payload: tested });
  }

  function markBad() {
    vscode.postMessage({ type: 'bisectBad', payload: tested });
  }

  function skip() {
    vscode.postMessage({ type: 'bisectSkip', payload: tested });
  }
</script>

<div class="bisect-banner banner-card" class:finished={state.phase === 'found'}>
  <div class="bisect-header">
    <i class="codicon codicon-search"></i>
    <span class="bisect-title">
      {#if state.phase === 'found'}
        {t('bisect.banner.found')}
      {:else}
        {t('bisect.banner.title')}
        {#if state.phase === 'testing'}
          <span class="bisect-remaining"> - {t('bisect.banner.remaining', { count: state.steps })}</span>
        {/if}
      {/if}
    </span>
  </div>

  {#if state.phase === 'found'}
    <div class="bisect-culprit">
      <i class="codicon codicon-git-commit"></i>
      <span class="bisect-hash">{shortHash(state.culprit)}</span>
      {#if state.subject}
        <span class="bisect-summary">{state.subject}</span>
      {/if}
    </div>
  {:else if state.phase === 'testing'}
    <div class="bisect-current">
      <span class="bisect-current-label">{t('bisect.banner.current')}</span>
      <span class="bisect-hash">{shortHash(state.current)}</span>
    </div>
  {/if}

  <div class="bisect-actions">
    {#if state.phase !== 'found'}
      <button class="banner-btn success" onclick={markGood}>
        <i class="codicon codicon-check"></i>
        {t('bisect.banner.good')}
      </button>
      <button class="banner-btn danger" onclick={markBad}>
        <i class="codicon codicon-close"></i>
        {t('bisect.banner.bad')}
      </button>
      <button class="banner-btn" onclick={skip}>
        {t('bisect.banner.skip')}
      </button>
    {/if}
    <button class="banner-btn bisect-reset" onclick={onReset}>
      {t('bisect.banner.reset')}
    </button>
  </div>
</div>

<style>
  .bisect-banner {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 14px;
    background: color-mix(in srgb, var(--status-info) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-info) 30%, transparent);
  }

  .bisect-banner.finished {
    background: color-mix(in srgb, var(--status-success) 8%, transparent);
    border-color: color-mix(in srgb, var(--status-success) 30%, transparent);
  }

  .bisect-header {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .bisect-header i {
    font-size: 14px;
    color: var(--status-info);
  }

  .bisect-banner.finished .bisect-header i {
    color: var(--status-success);
  }

  .bisect-title {
    font-size: inherit;
    font-weight: 600;
    color: var(--text-primary);
  }

  .bisect-remaining {
    font-weight: 400;
    color: var(--text-secondary);
  }

  .bisect-current {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: inherit;
    color: var(--text-secondary);
  }

  .bisect-culprit {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: inherit;
    padding: 6px 10px;
    background: rgba(128, 128, 128, 0.1);
    border-radius: 4px;
  }

  .bisect-culprit i {
    color: var(--text-secondary);
  }

  .bisect-hash {
    font-family: var(--vscode-editor-font-family, monospace);
    font-weight: 600;
    color: var(--text-primary);
  }

  .bisect-summary {
    color: var(--text-primary);
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bisect-actions {
    display: flex;
    gap: 6px;
  }

  .bisect-actions :global(.banner-btn) {
    font-size: inherit;
  }

  .bisect-reset {
    margin-left: auto;
  }
</style>
