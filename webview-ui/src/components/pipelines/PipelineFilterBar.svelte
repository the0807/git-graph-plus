<script lang="ts">
  import type { PipelineRun, PipelineState } from '../../../../src/pipelines/types';
  import { tooltip } from '../../lib/actions/tooltip';
  import { BRANCH_MENU_LIMIT, filterBranchesByName } from '../../lib/branch-menu';
  import { t } from '../../lib/i18n/index.svelte';
  import { refKey, type PipelineFilter } from '../../lib/utils/pipeline-filter.svelte';
  import BranchMenuMore from '../common/BranchMenuMore.svelte';
  import BranchMenuSearch from '../common/BranchMenuSearch.svelte';
  import FilterDropdown from '../common/FilterDropdown.svelte';
  import FilterOption from '../common/FilterOption.svelte';
  import SearchField from '../common/SearchField.svelte';
  import PipelineIcon from './PipelineIcon.svelte';

  // The Pipelines view's search field and filters.

  interface Props {
    filter: PipelineFilter;
    /** All loaded runs: their refs can be picked. */
    runs: readonly PipelineRun[];
    shownCount: number;
    remotes: string[];
    remote: string | null;
    onPickRemote: (remote: string) => void;
  }

  let { filter, runs, shownCount, remotes, remote, onPickRemote }: Props = $props();

  const STATES: readonly PipelineState[] = ['failed', 'running', 'pending', 'passed', 'canceled'];

  let inputEl: HTMLInputElement | undefined = $state();

  const refs = $derived([...new Map(runs.filter(run => run.ref).map(run => [refKey(run), { key: refKey(run), name: run.ref, tag: run.refKind === 'tag' }])).values()]);
  const refMatches = $derived(filterBranchesByName(refs, filter.refQuery));
  const pickedRef = $derived(refs.find(ref => ref.key === filter.ref));

  function pickRef(key: string | null) {
    filter.refOpen = false;
    filter.refQuery = '';
    filter.ref = key;
  }

  function pickRemote(name: string) {
    filter.remoteOpen = false;
    if (name !== remote) onPickRemote(name);
  }

  function clearSearch() {
    filter.query = '';
    inputEl?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (filter.refOpen || filter.stateOpen || filter.remoteOpen) filter.refOpen = filter.stateOpen = filter.remoteOpen = false;
    else if (filter.query) clearSearch();
    else inputEl?.blur();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="search-bar" role="group" {onkeydown}>
  <SearchField bind:value={filter.query} bind:inputEl placeholder={t('pipelines.searchPlaceholder')} noResults={filter.query !== '' && shownCount === 0}>
    {#if filter.active}
      <span class="search-count" class:empty={shownCount === 0}>{shownCount} / {runs.length}</span>
    {/if}
    {#if filter.query}
      <button class="nav-btn close-btn" onclick={clearSearch} aria-label={t('search.clear')} use:tooltip={t('search.clear')}>
        <i class="codicon codicon-close"></i>
      </button>
    {/if}
  </SearchField>

  <FilterDropdown bind:open={filter.refOpen} icon="codicon-git-branch" label={pickedRef?.name ?? t('pipelines.refFilter')} active={filter.ref !== null} tooltip={t('pipelines.refFilterTooltip')} tall>
    <BranchMenuSearch bind:value={filter.refQuery} />
    <FilterOption checked={filter.ref === null} onclick={() => pickRef(null)}>{t('search.allBranches')}</FilterOption>
    <div class="dd-sep"></div>
    {#each refMatches.slice(0, BRANCH_MENU_LIMIT) as ref (ref.key)}
      <FilterOption checked={filter.ref === ref.key} onclick={() => pickRef(ref.key)}>
        <i class="codicon codicon-{ref.tag ? 'tag' : 'git-branch'}"></i>{ref.name}
      </FilterOption>
    {/each}
    <BranchMenuMore total={refMatches.length} />
  </FilterDropdown>

  <FilterDropdown bind:open={filter.stateOpen} icon="codicon-list-filter" label={t('pipelines.stateFilter')} active={filter.states.size > 0} count={filter.states.size} tooltip={t('pipelines.stateFilter')}>
    <FilterOption checked={filter.states.size === 0} onclick={() => { filter.states = new Set(); }}>{t('reflog.filterAll')}</FilterOption>
    <div class="dd-sep"></div>
    {#each STATES as state (state)}
      <FilterOption checked={filter.states.has(state)} onclick={() => filter.toggleState(state)}>
        <PipelineIcon {state} decorative />{t(`pipelines.state.${state}`)}
      </FilterOption>
    {/each}
  </FilterDropdown>

  {#if remotes.length > 1}
    <FilterDropdown bind:open={filter.remoteOpen} icon="codicon-cloud" label={remote ?? ''} active={false} tooltip={t('createBranch.remote')}>
      {#each remotes as name (name)}
        <FilterOption checked={name === remote} onclick={() => pickRemote(name)}>{name}</FilterOption>
      {/each}
    </FilterDropdown>
  {/if}
</div>
