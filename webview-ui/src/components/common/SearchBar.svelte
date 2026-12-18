<script lang="ts">
  import FilterDropdown from './FilterDropdown.svelte';
  import FilterOption from './FilterOption.svelte';
  import SearchField from './SearchField.svelte';
  import { onDestroy, untrack } from 'svelte';
  import { buildSearchHaystacks, matchSearch, carryCurrentResult, type SearchHaystack } from '../../lib/commit-search';
  import type { Commit } from '../../lib/types';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import type { BranchInfo } from '../../lib/types';

  interface Props {
    /** `keepNavigation`: the same search ran again over reloaded commits, so
     *  the current result stays current if it still matches. */
    onResults: (matchedHashes: Set<string> | null, options?: { keepNavigation: boolean }) => void;
    onNavigate: (hash: string) => void;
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

  let query = $state('');
  let matchedHashes = $state<string[]>([]);
  let currentIndex = $state(-1);
  let inputEl: HTMLInputElement | undefined = $state();
  let filterOpen = $state(false);
  let branchFilterOpen = $state(false);
  let branchQuery = $state('');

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

  const localBranches = $derived(
    (remoteFilter.length === 0 || remoteFilter.includes('local'))
      ? branches.filter(b => !b.remote)
      : []
  );

  const remoteBranchGroups = $derived.by(() => {
    const groups = new Map<string, BranchInfo[]>();
    for (const b of branches) {
      const remote = b.remote;
      if (!remote) continue;
      if (remoteFilter.length === 0 || remoteFilter.includes(remote)) {
        const group = groups.get(remote);
        if (group) group.push(b);
        else groups.set(remote, [b]);
      }
    }
    return groups;
  });

  function filteredByQuery(list: BranchInfo[]): BranchInfo[] {
    if (!branchQuery.trim()) return list;
    const q = branchQuery.trim().toLowerCase();
    return list.filter(b => b.name.toLowerCase().includes(q));
  }

  // Rows each section shows: a repo with thousands of remote branches would
  // otherwise render them all on open. The search box narrows the rest.
  const BRANCH_SECTION_LIMIT = 200;
  const branchSections = $derived([
    { remote: null as string | null, branches: filteredByQuery(localBranches) },
    ...[...remoteBranchGroups].map(([remote, list]) => ({ remote: remote as string | null, branches: filteredByQuery(list) })),
  ].filter(s => s.branches.length > 0));
  const branchFilterSet = $derived(new Set(branchFilter));

  function toggleBranch(fullName: string) {
    const next = branchFilter.includes(fullName)
      ? branchFilter.filter(v => v !== fullName)
      : [...branchFilter, fullName];
    onBranchFilterChange(next);
  }

  function clearBranchFilter() {
    branchFilterOpen = false;
    branchQuery = '';
    onBranchFilterChange([]);
  }

  // One lowercased haystack per commit, so typing only scans cached strings.
  // Built on the first search over a commit list, not whenever the list
  // changes: saving a file replaces the list (its uncommitted row), and
  // rebuilding 100k strings each time nobody searches would be wasted.
  let haystackCache: { list: readonly Commit[]; haystacks: SearchHaystack[] } | null = null;
  function haystacksFor(list: readonly Commit[]) {
    if (haystackCache?.list !== list) haystackCache = { list, haystacks: buildSearchHaystacks(list) };
    return haystackCache.haystacks;
  }

  /** The query whose results are shown; '' when none are. */
  let searchedQuery = '';

  function doSearch() {
    const q = query.trim();
    if (!q) {
      clear();
      return;
    }

    const matched = matchSearch(haystacksFor(commitStore.commits), q);
    searchedQuery = q;
    matchedHashes = matched;
    currentIndex = matched.length > 0 ? 0 : -1;
    onResults(new Set(matched));

    if (matched.length > 0) {
      onNavigate(matched[0]);
    }
  }

  // The results were for the commits loaded then. A refresh or Load more
  // replaces them, so search again (without jumping to a result): otherwise
  // the count went stale and newly loaded matches were never found.
  $effect(() => {
    const list = commitStore.commits;
    untrack(() => {
      if (!searchedQuery) return;
      const matched = matchSearch(haystacksFor(list), searchedQuery);
      currentIndex = carryCurrentResult(matchedHashes, currentIndex, matched);
      matchedHashes = matched;
      onResults(new Set(matched), { keepNavigation: true });
    });
  });

  function navigatePrev() {
    if (matchedHashes.length === 0) return;
    // No current result (it stopped matching after a reload): start from the last.
    currentIndex = currentIndex < 0 ? matchedHashes.length - 1 : (currentIndex - 1 + matchedHashes.length) % matchedHashes.length;
    onNavigate(matchedHashes[currentIndex]);
  }

  function navigateNext() {
    if (matchedHashes.length === 0) return;
    currentIndex = (currentIndex + 1) % matchedHashes.length;
    onNavigate(matchedHashes[currentIndex]);
  }

  function handleKeydown(e: KeyboardEvent) {
    // Enter searches only from the search box: in a filter dropdown (its own
    // input, a branch row) it belongs to that control.
    if (e.key === 'Enter' && e.target === inputEl) {
      if (e.shiftKey) {
        navigatePrev();
      } else if (matchedHashes.length > 0 && query.trim()) {
        navigateNext();
      } else {
        doSearch();
      }
    }
    if (e.key === 'Escape') {
      // Handled here: the graph's own Esc (bisect, multi-select) must not run too.
      e.preventDefault();
      if (branchFilterOpen) {
        branchFilterOpen = false;
      } else if (filterOpen) {
        filterOpen = false;
      } else {
        clear();
        inputEl?.blur();
      }
    }
  }

  function clear() {
    searchedQuery = '';
    query = '';
    matchedHashes = [];
    currentIndex = -1;
    onResults(null);
  }

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  function onInput() {
    if (!query.trim()) {
      clear();
      return;
    }
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => { debounceTimer = null; doSearch(); }, 150);
  }

  // Clear the pending debounce on unmount so a delayed callback can't run
  // after the component is destroyed (would call onResults on a stale
  // parent closure and could leak the matchedHashes Set across remounts).
  onDestroy(() => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    // Hidden (another tab, a bisect): its results must not keep dimming the
    // graph and hiding Load more while no search box shows them.
    onResults(null);
  });

  function toggleFilter(value: string) {
    const next = remoteFilter.includes(value)
      ? remoteFilter.filter(v => v !== value)
      : [...remoteFilter, value];
    onFilterChange(next);
  }

  function clearFilter() {
    filterOpen = false;
    onFilterChange([]);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="search-bar" role="group" onkeydown={handleKeydown}>
  <SearchField bind:value={query} bind:inputEl placeholder={t('search.placeholder')} noResults={!!query && matchedHashes.length === 0} oninput={onInput}>
    {#if query}
      <span class="search-count" class:empty={matchedHashes.length === 0}>
        {#if matchedHashes.length > 0}
          <span class="count-current">{currentIndex >= 0 ? currentIndex + 1 : '-'}</span><span class="count-sep">/</span><span class="count-total">{matchedHashes.length}</span>
        {:else}
          {t('search.noResults')}
        {/if}
      </span>
      <span class="nav-divider"></span>
      <button class="nav-btn" onclick={navigatePrev} disabled={matchedHashes.length === 0} aria-label={t('search.prev')} use:tooltip={t('search.prev')}>
        <i class="codicon codicon-chevron-up"></i>
      </button>
      <button class="nav-btn" onclick={navigateNext} disabled={matchedHashes.length === 0} aria-label={t('search.next')} use:tooltip={t('search.next')}>
        <i class="codicon codicon-chevron-down"></i>
      </button>
      <button class="nav-btn close-btn" onclick={clear} aria-label={t('search.clear')} use:tooltip={t('search.clear')}>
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

  <FilterDropdown bind:open={filterOpen} icon="codicon-list-filter" label={t('search.sourceFilter')} active={filterActive} count={remoteFilter.length} tooltip={t('search.sourceFilterTooltip')}>
    <FilterOption checked={!filterActive} onclick={clearFilter}>
      {t('search.allBranches')}
    </FilterOption>
    <div class="dd-sep"></div>
    <FilterOption checked={remoteFilter.includes('local')} onclick={() => toggleFilter('local')}>
      {t('search.local')}
    </FilterOption>
    {#if remotes.length > 0}
      <div class="dd-sep"></div>
      {#each remotes as remote}
        <FilterOption checked={remoteFilter.includes(remote)} onclick={() => toggleFilter(remote)}>
          <span class="remote-name"><i class="codicon codicon-cloud remote-icon"></i>{remote}</span>
        </FilterOption>
      {/each}
    {/if}
  </FilterDropdown>

  <FilterDropdown bind:open={branchFilterOpen} icon="codicon-git-branch" label={t('search.branchFilter')} active={branchFilterActive} count={branchFilter.length} tooltip={t('search.branchFilterTooltip')} tall>
    <div class="branch-search-wrap">
      <input
        class="menu-search-input"
        type="text"
        bind:value={branchQuery}
        placeholder={t('search.filterBranches')}
        autocomplete="off"
      />
    </div>
    <FilterOption checked={!branchFilterActive} onclick={clearBranchFilter}>
      {t('search.allBranches')}
    </FilterOption>
    {#each branchSections as section (section.remote ?? '')}
      <div class="dd-sep"></div>
      <div class="dd-section-header">
        {#if section.remote === null}
          {t('search.local')}
        {:else}
          <i class="codicon codicon-cloud remote-icon"></i>{section.remote}
        {/if}
      </div>
      {#each section.branches.slice(0, BRANCH_SECTION_LIMIT) as b (b.name)}
        <FilterOption checked={branchFilterSet.has(b.name)} onclick={() => toggleBranch(b.name)}>
          {b.name}
        </FilterOption>
      {/each}
      {#if section.branches.length > BRANCH_SECTION_LIMIT}
        <div class="dd-more">{t('search.moreBranches', { count: section.branches.length - BRANCH_SECTION_LIMIT })}</div>
      {/if}
    {/each}
  </FilterDropdown>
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

  /* ── Filter ── */

  .remote-name {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }

  .remote-icon {
    font-size: 13px;
  }

  .branch-search-wrap {
    padding: 6px 8px 4px;
    border-bottom: 1px solid var(--border-color);
  }

  .dd-more {
    padding: 3px 12px;
    color: var(--text-secondary);
    font-style: italic;
  }

  .dd-section-header {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 12px;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.06em;
    color: var(--text-secondary);
    text-transform: uppercase;
    pointer-events: none;
  }

</style>
