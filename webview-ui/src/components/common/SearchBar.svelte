<script lang="ts">
  import SourceFilter from './SourceFilter.svelte';
  import BranchFilter from './BranchFilter.svelte';
  import { SearchResults, type SearchResultsOptions } from '../../lib/utils/search-results.svelte';
  import SearchField from './SearchField.svelte';
  import { onDestroy, untrack } from 'svelte';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { bannerSlide } from '../../lib/banner-slide';
  import { barSlide } from '../../lib/bar-slide';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import type { BranchInfo } from '../../lib/types';

  interface Props {
    onResults: SearchResultsOptions['onResults'];
    onNavigate: SearchResultsOptions['onNavigate'];
    remotes?: string[];
    remoteFilter?: string[];
    onFilterChange?: (filter: string[]) => void;
    branches?: BranchInfo[];
    branchFilter?: string[];
    onBranchFilterChange?: (filter: string[]) => void;
    showReflogCommits?: boolean;
    onToggleReflogCommits?: () => void;
    simplifyGraph?: boolean;
    onToggleSimplifyGraph?: () => void;
  }

  let {
    onResults,
    onNavigate,
    remotes = [],
    remoteFilter = [],
    onFilterChange = () => {},
    branches = [],
    branchFilter = [],
    onBranchFilterChange = () => {},
    showReflogCommits = false,
    onToggleReflogCommits = () => {},
    simplifyGraph = false,
    onToggleSimplifyGraph = () => {},
  }: Props = $props();

  const search = new SearchResults({ onResults: (...args) => onResults(...args), onNavigate: hash => onNavigate(hash) });
  // The rest of the history couldn't be searched.
  const incomplete = $derived(search.history.answer?.failed ? t('search.historyFailed') : null);
  let inputEl: HTMLInputElement | undefined = $state();
  let filterOpen = $state(false);
  let branchFilterOpen = $state(false);

  const filterActive = $derived(remoteFilter.length > 0);

  const branchFilterActive = $derived(branchFilter.length > 0);

  // Reflog commits are only added to the unfiltered graph (#64), so while a
  // filter is on the tooltip says why the toggle has no visible effect.
  const reflogTooltip = $derived(
    (showReflogCommits ? t('search.hideReflogCommits') : t('search.showReflogCommits'))
      + (showReflogCommits && (filterActive || branchFilterActive) ? ` (${t('search.reflogFiltered')})` : ''),
  );

  const followTooltip = $derived(uiPrefs.followMessages ? t('search.stopFollowingMessages') : t('search.followMessages'));

  function handleKeydown(e: KeyboardEvent) {
    // Enter searches only from the search box: in a filter dropdown (its own
    // input, a branch row) it belongs to that control.
    if (isSubmitEnter(e) && e.target === inputEl) {
      search.submit(e.shiftKey);
    }
    if (e.key === 'Escape') {
      // Handled here: the graph's own Esc (bisect, multi-select) must not run too.
      e.preventDefault();
      if (branchFilterOpen) {
        branchFilterOpen = false;
      } else if (filterOpen) {
        filterOpen = false;
      } else {
        search.clear();
        inputEl?.blur();
      }
    }
  }

  $effect(() => {
    const list = commitStore.commits;
    untrack(() => search.searchAgain(list));
  });
  onDestroy(() => search.dispose());
</script>

<!-- Bisect's bar takes its place, and moves the same way: the graph stays where it is. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="search-bar" role="group" onkeydown={handleKeydown} transition:bannerSlide>
  <SearchField bind:value={search.query} bind:inputEl placeholder={t('search.placeholder')} noResults={search.foundNothing} oninput={search.onInput}>
    {#if search.query}
      <span class="search-count" class:empty={search.foundNothing}>
        {#if search.matchedHashes.length > 0}
          <span class="count-current">{search.currentIndex >= 0 ? search.currentIndex + 1 : '-'}</span><span class="count-sep">/</span><span class="count-total">{search.matchedHashes.length}{search.history.answer?.truncated ? '+' : ''}</span>
        {:else if search.foundNothing}
          {t('search.noResults')}
        {/if}
      </span>
      {#if search.history.pending}
        <span class="spinner history-spinner" role="status" aria-label={t('search.searchingHistory')} use:tooltip={t('search.searchingHistory')}></span>
      {:else if incomplete}
        <i class="codicon codicon-warning history-warning" role="img" aria-label={incomplete} use:tooltip={incomplete}></i>
      {/if}
      <span class="nav-divider"></span>
      <button class="nav-btn" onclick={search.navigatePrev} disabled={search.matchedHashes.length === 0} aria-label={t('search.prev')} use:tooltip={t('search.prev')}>
        <i class="codicon codicon-chevron-up"></i>
      </button>
      <button class="nav-btn" onclick={search.navigateNext} disabled={search.matchedHashes.length === 0} aria-label={t('search.next')} use:tooltip={t('search.next')}>
        <i class="codicon codicon-chevron-down"></i>
      </button>
      <button class="nav-btn close-btn" onclick={search.clear} aria-label={t('search.clear')} use:tooltip={t('search.clear')}>
        <i class="codicon codicon-close"></i>
      </button>
    {/if}
  </SearchField>

  <!-- First, so that only the search field changes its width as it comes and goes. -->
  {#if uiStore.graphIsWide}
    <button
      class="square-btn follow-btn"
      class:active={uiPrefs.followMessages}
      aria-pressed={uiPrefs.followMessages}
      onclick={() => uiPrefs.set({ followMessages: !uiPrefs.followMessages })}
      aria-label={followTooltip}
      use:tooltip={followTooltip}
      transition:barSlide
    >
      <i class="codicon {uiPrefs.followMessages ? 'codicon-pinned' : 'codicon-pin'}"></i>
    </button>
  {/if}

  <button
    class="square-btn reflog-btn"
    class:active={showReflogCommits}
    aria-pressed={showReflogCommits}
    onclick={() => onToggleReflogCommits()}
    aria-label={reflogTooltip}
    use:tooltip={reflogTooltip}
  >
    <i class="codicon codicon-history"></i>
  </button>

  <button
    class="square-btn simplify-btn"
    class:active={simplifyGraph}
    aria-pressed={simplifyGraph}
    disabled={uiStore.slice !== null}
    onclick={() => onToggleSimplifyGraph()}
    aria-label={simplifyGraph ? t('search.showFullGraph') : t('search.simplifyGraph')}
    use:tooltip={simplifyGraph ? t('search.showFullGraph') : t('search.simplifyGraph')}
  >
    <i class="codicon {simplifyGraph ? 'codicon-unfold' : 'codicon-fold'}"></i>
  </button>

  <SourceFilter bind:open={filterOpen} {remotes} {remoteFilter} onChange={onFilterChange} />
  <BranchFilter bind:open={branchFilterOpen} {branches} {branchFilter} {remoteFilter} onChange={onBranchFilterChange} />
</div>

<style>
  .count-current {
    color: var(--text-primary);
    font-weight: 600;
  }

  .count-sep {
    opacity: 0.4;
    margin: 0 1px;
  }

  .count-total {
    opacity: 0.7;
  }

  .history-spinner {
    width: 1.1rem;
    height: 1.1rem;
    margin: 0 0.2rem;
    flex-shrink: 0;
  }

  .history-warning {
    font-size: 1.4rem;
    color: var(--status-warning);
    flex-shrink: 0;
  }

  .nav-divider {
    width: 1px;
    height: 1.4rem;
    background: var(--border-color);
    margin: 0 0.2rem;
    flex-shrink: 0;
  }
</style>
