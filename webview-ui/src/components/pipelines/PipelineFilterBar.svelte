<script lang="ts">
  import { remoteBranchParts } from '../../../../src/git/branch-kind';
  import type { PipelineForge, PipelineRun, PipelineState } from '../../../../src/pipelines/types';
  import { tooltip } from '../../lib/actions/tooltip';
  import { remoteAddress, withRemoteAddress } from '../../lib/remote-address';
  import { BRANCH_MENU_LIMIT, filterBranchesByName } from '../../lib/branch-menu';
  import { t } from '../../lib/i18n/index.svelte';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { REF_ICONS } from '../../lib/pipeline-format';
  import { refKey, type PipelineFilter } from '../../lib/utils/pipeline-filter.svelte';
  import BranchMenuMore from '../common/BranchMenuMore.svelte';
  import BranchMenuSearch from '../common/BranchMenuSearch.svelte';
  import FilterDropdown from '../common/FilterDropdown.svelte';
  import FilterOption from '../common/FilterOption.svelte';
  import SearchField from '../common/SearchField.svelte';
  import ListButton from './ListButton.svelte';
  import PipelineIcon from './PipelineIcon.svelte';

  // The search field above the list, and the filters on a line of their own.

  interface Props {
    filter: PipelineFilter;
    /** All loaded runs. */
    runs: readonly PipelineRun[];
    shownCount: number;
    /** Little room: the filters show their icons only, to fit on one line. */
    compact: boolean;
    /** Null while there are no runs. */
    forge: PipelineForge | null;
    remotes: string[];
    remote: string | null;
    onPickRemote: (remote: string) => void;
    /** Fold the list and this bar away; null where nothing is beside them. */
    onFold: (() => void) | null;
  }

  let { filter, runs, shownCount, compact, forge, remotes, remote, onPickRemote, onFold }: Props = $props();

  const STATES: readonly PipelineState[] = ['failed', 'running', 'pending', 'passed', 'canceled'];

  let inputEl: HTMLInputElement | undefined = $state();

  // GitLab's own name for them; neither is translated.
  const requestName = $derived(forge === 'gitlab' ? 'MR' : 'PR');

  const option = (name: string, kind: PipelineRun['refKind']) => ({ key: refKey({ ref: name, refKind: kind }), name, kind });
  const refs = $derived([...new Map(runs.filter(run => run.ref).map(run => [refKey(run), option(run.ref, run.refKind)])).values()]);
  // Those with the latest runs come first, then all others the remote has. Only
  // read by an open menu, as there can be thousands.
  const branches = $derived.by(() => {
    const recent = [...refs.filter(ref => ref.kind === 'branch'), ...refs.filter(ref => ref.kind === 'tag')];
    const others = [
      ...branchStore.remoteBranches.filter(b => b.remote === remote).map(b => option(remoteBranchParts(b).branch, 'branch')),
      ...branchStore.tags.map(tag => option(tag.name, 'tag')),
    ];
    return [...new Map([...recent, ...others].map(ref => [ref.key, ref])).values()];
  });
  const branchMatches = $derived(filterBranchesByName(branches, filter.refQuery));

  const requestChoices = $derived([
    { value: null, label: t('search.allBranches') },
    { value: 'only', label: t('pipelines.requestsOnly', { name: requestName }) },
    { value: 'hide', label: t('pipelines.requestsHidden', { name: requestName }) },
  ] as const);
  const requestLabel = $derived(requestChoices.find(choice => choice.value !== null && choice.value === filter.requests)?.label);

  function allBranches() {
    filter.closeMenus();
    filter.clearRefs();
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
    if (filter.menuOpen) filter.closeMenus();
    else if (filter.query) clearSearch();
    else inputEl?.blur();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="search-bar" role="group" {onkeydown}>
  <div class="search-line">
    {#if onFold}<ListButton action="hide" onclick={onFold} />{/if}
    <SearchField bind:value={filter.query} bind:inputEl placeholder={t(compact ? 'pipelines.search' : 'pipelines.searchPlaceholder')} hint={compact ? t('pipelines.searchPlaceholder') : undefined} noResults={filter.query !== '' && shownCount === 0}>
      {#if filter.active}
        <span class="search-count" class:empty={shownCount === 0}>{shownCount} / {runs.length}</span>
      {/if}
      {#if filter.query}
        <button class="nav-btn close-btn" onclick={clearSearch} aria-label={t('search.clear')} use:tooltip={t('search.clear')}>
          <i class="codicon codicon-close"></i>
        </button>
      {/if}
    </SearchField>
  </div>

  <div class="filter-line">
    {#if remote !== null}
      <FilterDropdown fromLeft bind:open={filter.remoteOpen} icon="codicon-cloud" label={remote} active={false} {compact} tooltip={withRemoteAddress(`${t('createBranch.remote')}: ${remote}`, remote)}>
        {#each remotes as name (name)}
          <FilterOption checked={name === remote} onclick={() => pickRemote(name)} tooltip={remoteAddress(name)} {name} />
        {/each}
      </FilterDropdown>
    {/if}

    <FilterDropdown fromLeft bind:open={filter.refOpen} icon="codicon-git-branch" label={t('pipelines.refFilter')} active={filter.refCount > 0} count={filter.refCount} {compact} tooltip={t('pipelines.refFilterTooltip')} tall>
      <BranchMenuSearch bind:value={filter.refQuery} />
      <FilterOption checked={filter.refCount === 0} onclick={allBranches}>{t('search.allBranches')}</FilterOption>
      <div class="menu-line"></div>
      {#each branchMatches.slice(0, BRANCH_MENU_LIMIT) as ref (ref.key)}
        <FilterOption checked={filter.hasRef(ref.key)} onclick={() => filter.toggleRef(ref.key)} name={ref.name}>
          <i class="codicon codicon-{REF_ICONS[ref.kind]}"></i>
        </FilterOption>
      {/each}
      <BranchMenuMore total={branchMatches.length} />
    </FilterDropdown>

    {#if forge !== null}
      <FilterDropdown fromLeft bind:open={filter.requestOpen} icon="codicon-git-pull-request" label={(!compact && requestLabel) || requestName} active={filter.requests !== null} {compact} tooltip={(compact && requestLabel) || t('pipelines.requestFilterTooltip', { name: requestName })}>
        {#each requestChoices as choice (choice.value)}
          <FilterOption checked={filter.requests === choice.value} onclick={() => { filter.closeMenus(); filter.requests = choice.value; }}>{choice.label}</FilterOption>
        {/each}
      </FilterDropdown>
    {/if}

    <FilterDropdown fromLeft bind:open={filter.stateOpen} icon="codicon-list-filter" label={t('pipelines.stateFilter')} active={filter.states.size > 0} count={filter.states.size} {compact} tooltip={t('pipelines.stateFilter')}>
      <FilterOption checked={filter.states.size === 0} onclick={() => { filter.states = new Set(); }}>{t('reflog.filterAll')}</FilterOption>
      <div class="menu-line"></div>
      {#each STATES as state (state)}
        <FilterOption checked={filter.states.has(state)} onclick={() => filter.toggleState(state)}>
          <PipelineIcon {state} decorative />{t(`pipelines.state.${state}`)}
        </FilterOption>
      {/each}
    </FilterDropdown>
  </div>
</div>

<style>
  /* The four filters fit on one line at the list's default width. */
  .search-bar { flex-wrap: wrap; }

  .search-line, .filter-line {
    flex: 0 0 100%;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  /* A long name is cut rather than on a second line. */
  .filter-line :global(.filter-wrap) { flex-shrink: 1; min-width: 0; }
  .filter-line :global(.filter-wrap:first-child) { flex-shrink: 0; }

  .search-line :global(.search-row) { min-width: 0; }
</style>
