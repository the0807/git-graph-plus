<script lang="ts">
  import SourceFilter from './SourceFilter.svelte';
  import BranchFilter from './BranchFilter.svelte';
  import { SearchResults, type SearchResultsOptions } from '../../lib/utils/search-results.svelte';
  import SearchField from './SearchField.svelte';
  import { onDestroy, untrack } from 'svelte';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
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
    headOffscreen?: boolean;
    onJumpToHead?: () => void;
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
    headOffscreen = false,
    onJumpToHead = () => {},
    showReflogCommits = false,
    onToggleReflogCommits = () => {},
    simplifyGraph = false,
    onToggleSimplifyGraph = () => {},
  }: Props = $props();

  const search = new SearchResults({ onResults: (...args) => onResults(...args), onNavigate: hash => onNavigate(hash) });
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

  // A HEAD folded away (#95) still counts: the jump unhides it first.
  const hasHead = $derived(commitStore.headHash !== null || commitStore.hiddenHashes.has(branchStore.head.hash));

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

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="search-bar" role="group" onkeydown={handleKeydown}>
  <SearchField bind:value={search.query} bind:inputEl placeholder={t('search.placeholder')} noResults={!!search.query && search.matchedHashes.length === 0} oninput={search.onInput}>
    {#if search.query}
      <span class="search-count" class:empty={search.matchedHashes.length === 0}>
        {#if search.matchedHashes.length > 0}
          <span class="count-current">{search.currentIndex >= 0 ? search.currentIndex + 1 : '-'}</span><span class="count-sep">/</span><span class="count-total">{search.matchedHashes.length}</span>
        {:else}
          {t('search.noResults')}
        {/if}
      </span>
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

  <button
    class="square-btn head-btn"
    class:active={headOffscreen}
    onclick={() => onJumpToHead()}
    disabled={!hasHead}
    aria-label={t('search.jumpToHead')}
    use:tooltip={t('search.jumpToHead')}
  >
    <i class="codicon codicon-location"></i>
  </button>

  <button
    class="square-btn head-btn reflog-btn"
    class:active={showReflogCommits}
    aria-pressed={showReflogCommits}
    onclick={() => onToggleReflogCommits()}
    aria-label={reflogTooltip}
    use:tooltip={reflogTooltip}
  >
    <i class="codicon codicon-history"></i>
  </button>

  <button
    class="square-btn head-btn simplify-btn"
    class:active={simplifyGraph}
    aria-pressed={simplifyGraph}
    disabled={uiStore.pinnedHash !== null}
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

  .nav-divider {
    width: 1px;
    height: 14px;
    background: var(--border-color);
    margin: 0 2px;
    flex-shrink: 0;
  }
</style>
