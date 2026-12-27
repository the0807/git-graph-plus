<script lang="ts">
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { BRANCH_MENU_LIMIT, filterBranchesByName } from '../../lib/branch-menu';
  import { t } from '../../lib/i18n/index.svelte';
  import { reflogActionColor } from '../../lib/reflog-action';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import type { ReflogFilter } from '../../lib/utils/reflog-filter.svelte';
  import BranchMenuMore from './BranchMenuMore.svelte';
  import BranchMenuSearch from './BranchMenuSearch.svelte';
  import FilterDropdown from './FilterDropdown.svelte';
  import FilterOption from './FilterOption.svelte';
  import SearchField from './SearchField.svelte';

  // The reflog view's search field and filters.

  interface Props {
    filter: ReflogFilter;
    /** The ref whose reflog is shown. */
    selectedRef: string;
    onPickRef: (ref: string) => void;
    shownCount: number;
    totalCount: number;
  }

  let { filter, selectedRef, onPickRef, shownCount, totalCount }: Props = $props();

  let inputEl: HTMLInputElement | undefined = $state();

  const ACTION_TYPES = ['commit', 'checkout', 'reset', 'rebase', 'merge', 'cherry-pick', 'revert', 'stash', 'pull'] as const;

  const refMatches = $derived(filterBranchesByName(branchStore.localBranches, filter.refQuery));
  // HEAD, the default, stays whatever is typed.
  const refOptions = $derived(['HEAD', ...refMatches.slice(0, BRANCH_MENU_LIMIT).map(b => b.name)]);

  const refActive = $derived(!!selectedRef && selectedRef !== 'HEAD');
  const actionActive = $derived(filter.actions.size > 0);

  function pickRef(ref: string) {
    filter.refOpen = false;
    filter.refQuery = '';
    if (selectedRef !== ref) onPickRef(ref);
  }

  function clearSearch() {
    filter.query = '';
    inputEl?.focus();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (filter.refOpen)    { filter.refOpen = false; }
      else if (filter.actionOpen) { filter.actionOpen = false; }
      else if (filter.query) { clearSearch(); }
      else { inputEl?.blur(); }
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="search-bar" role="group" onkeydown={handleKeydown}>
  <SearchField bind:value={filter.query} bind:inputEl placeholder={t('reflog.searchPlaceholder')} noResults={!!filter.query && shownCount === 0 && totalCount > 0}>
    {#if filter.query || actionActive || filter.danglingOnly}
      <span class="search-count" class:empty={shownCount === 0}>
        {#if shownCount === 0}
          {t('search.noResults')}
        {:else if filter.query}
          {t('reflog.matchCount', { n: shownCount })}
        {:else}
          {shownCount} / {totalCount}
        {/if}
      </span>
      {#if filter.query}
        <button class="nav-btn close-btn" onclick={clearSearch} aria-label={t('search.clear')} use:tooltip={t('search.clear')}>
          <i class="codicon codicon-close"></i>
        </button>
      {/if}
    {/if}
  </SearchField>

  <!-- Lost commits toggle, before the filters as the graph's toggles are -->
  <button
    class="square-btn toggle-btn"
    class:active={filter.danglingOnly}
    aria-pressed={filter.danglingOnly}
    onclick={() => { filter.danglingOnly = !filter.danglingOnly; }}
    aria-label={t('reflog.filterDanglingOnly')}
    use:tooltip={t('reflog.filterDanglingOnly')}
  >
    <i class="codicon codicon-warning"></i>
  </button>

  <FilterDropdown bind:open={filter.refOpen} icon="codicon-git-branch" label={selectedRef} active={refActive} tooltip={`${t('reflog.filterRef')}: ${selectedRef}`} tall>
    <BranchMenuSearch bind:value={filter.refQuery} />
    {#each refOptions as ref (ref)}
      <button
        class="dd-item menu-row"
        class:active={selectedRef === ref}
        aria-pressed={selectedRef === ref}
        use:tooltip={ifCut(ref)}
        onclick={() => pickRef(ref)}
      >
        <span class="dd-radio" class:checked={selectedRef === ref}></span>
        <span class="dd-ref-name truncate">{ref}</span>
      </button>
    {/each}
    <BranchMenuMore total={refMatches.length} />
  </FilterDropdown>

  <FilterDropdown bind:open={filter.actionOpen} icon="codicon-list-filter" label={t('reflog.filterAction')} active={actionActive} count={filter.actions.size} tooltip={t('reflog.filterAction')}>
    <FilterOption checked={filter.actions.size === 0} onclick={() => { filter.actions = new Set(); }}>
      {t('reflog.filterAll')}
    </FilterOption>
    <div class="dd-sep"></div>
    {#each ACTION_TYPES as action}
      {@const color = reflogActionColor(action)}
      <FilterOption checked={filter.actions.has(action)} onclick={() => filter.toggleAction(action)}>
        <span class="action-dot-sm" style="background: {color}"></span>
        {action}
      </FilterOption>
    {/each}
  </FilterDropdown>
</div>

<style>
  /* ── Lost commits toggle ────────────────────────── */
  /* Dangling commits: the warning color, not the usual focus blue. */
  .toggle-btn:hover:not(:disabled) {
    color: var(--status-warning);
  }

  .toggle-btn.active:not(:disabled) {
    border-color: var(--status-warning);
    color: var(--status-warning);
    background: color-mix(in srgb, var(--status-warning) 14%, transparent);
  }

  /* ── Dropdowns ───────────────────────────────────────── */

  .dd-ref-name {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: var(--text-sm);
  }

  .dd-radio {
    width: 1.4rem;
    height: 1.4rem;
    border: 1px solid var(--text-secondary);
    border-radius: 50%;
    flex-shrink: 0;
    position: relative;
  }

  .dd-radio.checked {
    border-color: var(--vscode-button-background, #0078d4);
  }

  .dd-radio.checked::after {
    content: '';
    position: absolute;
    inset: 0.3rem;
    background: var(--vscode-button-background, #0078d4);
    border-radius: 50%;
  }

  .action-dot-sm {
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 50%;
    flex-shrink: 0;
  }
</style>
