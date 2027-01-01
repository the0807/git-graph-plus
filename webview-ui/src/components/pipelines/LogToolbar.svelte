<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import type { LogView } from '../../lib/utils/log-view.svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import SearchField from '../common/SearchField.svelte';

  // What can be done with the log of a job, in the head of its panel.

  interface Props {
    view: LogView;
    /** The first line in view. */
    topLine: () => number;
  }

  let { view, topLine }: Props = $props();

  let field: HTMLInputElement | undefined = $state();
  // svelte-ignore state_referenced_locally
  let query = $state(view.query);

  const foldLabel = $derived(t(view.allFolded ? 'pipelines.expandSteps' : 'pipelines.collapseSteps'));

  const search = () => view.search(query, view.currentMatch?.line ?? topLine());

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      view.stepMatch(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape' && query !== '') {
      // The next one closes the panel.
      e.preventDefault();
      e.stopPropagation();
      query = '';
      search();
    }
  }

  function copy() {
    getVsCodeApi().postMessage({ type: 'copyToClipboard', payload: { text: view.log?.lines.join('\n') ?? '' } });
  }

  export function focusSearch() {
    field?.focus();
    field?.select();
  }
</script>

{#if view.errors.length > 0}
  <div class="errors" role="group" aria-label={t('pipelines.errorCount', { n: view.error + 1, count: view.errors.length })}>
    <i class="codicon codicon-error"></i>
    <span class="error-count">{view.error + 1} / {view.errors.length}</span>
    <button class="icon-btn" aria-label={t('pipelines.previousError')} use:tooltip={t('pipelines.previousError')} onclick={() => view.stepError(-1)}><i class="codicon codicon-arrow-up"></i></button>
    <button class="icon-btn" aria-label={t('pipelines.nextError')} use:tooltip={t('pipelines.nextError')} onclick={() => view.stepError(1)}><i class="codicon codicon-arrow-down"></i></button>
  </div>
{/if}
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="search" {onkeydown}>
  <SearchField bind:value={query} bind:inputEl={field} placeholder={t('pipelines.searchLog')} noResults={query !== '' && view.matches.length === 0} oninput={search}>
    {#if query !== ''}
      <span class="search-count" class:empty={view.matches.length === 0} role="status">{view.matches.length === 0 ? t('search.noResults') : `${view.match + 1} / ${view.matches.length}`}</span>
      <button class="nav-btn" disabled={view.matches.length === 0} aria-label={t('search.prev')} use:tooltip={t('search.prev')} onclick={() => view.stepMatch(-1)}><i class="codicon codicon-arrow-up"></i></button>
      <button class="nav-btn" disabled={view.matches.length === 0} aria-label={t('search.next')} use:tooltip={t('search.next')} onclick={() => view.stepMatch(1)}><i class="codicon codicon-arrow-down"></i></button>
    {/if}
  </SearchField>
</div>
<span class="divider"></span>
<div class="tools">
  {#if view.openable.length > 0}
    <button class="icon-btn" aria-label={foldLabel} use:tooltip={foldLabel} onclick={() => view.toggleAll()}><i class="codicon codicon-{view.allFolded ? 'expand-all' : 'collapse-all'}"></i></button>
  {/if}
  <button class="icon-btn" class:active={uiPrefs.wrapLogLines} aria-pressed={uiPrefs.wrapLogLines} aria-label={t('pipelines.wrapLines')} use:tooltip={t('pipelines.wrapLines')} onclick={() => uiPrefs.set({ wrapLogLines: !uiPrefs.wrapLogLines })}><i class="codicon codicon-word-wrap"></i></button>
  <button class="icon-btn" aria-label={t('pipelines.copyLog')} use:tooltip={t('pipelines.copyLog')} onclick={copy}><i class="codicon codicon-copy"></i></button>
</div>
<span class="divider"></span>

<style>
  .errors {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    height: var(--control-height);
    padding-left: 0.9rem;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
    color: var(--status-danger);
    font-size: var(--text-sm);
  }

  .errors > .codicon { font-size: 1.4rem; margin-right: 0.5rem; }
  .errors .icon-btn { color: inherit; }
  .error-count { margin-right: 0.3rem; font-variant-numeric: tabular-nums; white-space: nowrap; }

  .search { display: flex; flex: 0 1 26rem; min-width: 14rem; font-size: var(--text-sm); }
  .tools { display: flex; flex-shrink: 0; }

  .divider {
    flex-shrink: 0;
    width: 1px;
    height: 1.8rem;
    background: var(--border-color);
  }

  /* As the head of the panel (JobPanel.svelte). */
  @container (max-width: 80rem) {
    .search { order: 1; flex: 1 0 calc(100% - 16rem); }
    .errors { order: 2; }
    .divider { display: none; }
  }
</style>
