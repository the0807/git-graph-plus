<script lang="ts">
  import type { PipelineForge, PipelineRun, PipelineState } from '../../../../src/pipelines/types';
  import { tooltip } from '../../lib/actions/tooltip';
  import { remoteAddress, withRemoteAddress } from '../../lib/remote-address';
  import { BRANCH_MENU_LIMIT, filterBranchesByName } from '../../lib/branch-menu';
  import { t } from '../../lib/i18n/index.svelte';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import { REF_ICONS } from '../../lib/pipeline-format';
  import { refKey, type PipelineFilter, type PipelineScope } from '../../lib/utils/pipeline-filter.svelte';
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
    /** All loaded runs: their refs can be picked. */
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

  const refs = $derived([...new Map(runs.filter(run => run.ref).map(run => [refKey(run), { key: refKey(run), name: run.ref, kind: run.refKind }])).values()]);
  const branches = $derived([...refs.filter(ref => ref.kind === 'branch'), ...refs.filter(ref => ref.kind === 'tag')]);
  const requests = $derived(refs.filter(ref => ref.kind === 'request'));
  const branchMatches = $derived(filterBranchesByName(branches, filter.refQuery));
  const requestMatches = $derived(filterBranchesByName(requests, filter.requestQuery));

  const pickedBranches = $derived(filter.refCount(false));
  const pickedRequests = $derived(filter.refCount(true));
  const requestScope = $derived(filter.scope?.kind === 'refs' ? null : filter.scope?.kind ?? null);

  function pick(scope: PipelineScope | null) {
    filter.closeMenus();
    filter.scope = scope;
  }

  const requestLabel = $derived(requestScope === 'requests' ? t('pipelines.requestsOnly', { name: requestName }) : requestScope === 'no-requests' ? t('pipelines.requestsHidden', { name: requestName }) : requestName);

  function allBranches() {
    filter.closeMenus();
    filter.clearRefs(false);
  }

  /** Picked branches stay. */
  function allRequests() {
    if (filter.scope?.kind !== 'refs') return hideRequests(false);
    if (uiPrefs.hidePipelineRequests) uiPrefs.setHidePipelineRequests(false);
    filter.closeMenus();
    filter.clearRefs(true);
  }

  /** Kept until the user changes it; the other choices are for now. */
  function hideRequests(hide: boolean) {
    if (hide !== uiPrefs.hidePipelineRequests) uiPrefs.setHidePipelineRequests(hide);
    pick(null);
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

{#snippet refOptions(matches: typeof refs)}
  {#each matches.slice(0, BRANCH_MENU_LIMIT) as ref (ref.key)}
    <FilterOption checked={filter.hasRef(ref.key)} onclick={() => filter.toggleRef(ref.key)} name={ref.name}>
      <i class="codicon codicon-{REF_ICONS[ref.kind]}"></i>
    </FilterOption>
  {/each}
  <BranchMenuMore total={matches.length} />
{/snippet}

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

  <FilterDropdown fromLeft bind:open={filter.refOpen} icon="codicon-git-branch" label={t('pipelines.refFilter')} active={pickedBranches > 0} count={pickedBranches} {compact} tooltip={t('pipelines.refFilterTooltip')} tall>
    <BranchMenuSearch bind:value={filter.refQuery} />
    <FilterOption checked={pickedBranches === 0} onclick={allBranches}>{t('search.allBranches')}</FilterOption>
    <div class="dd-sep"></div>
    {@render refOptions(branchMatches)}
  </FilterDropdown>

  {#if requests.length > 0 || pickedRequests > 0 || requestScope === 'requests'}
    <FilterDropdown fromLeft bind:open={filter.requestOpen} icon="codicon-git-pull-request" label={requestLabel} active={pickedRequests > 0 || requestScope !== null} count={pickedRequests} {compact} tooltip={compact && requestScope ? requestLabel : t('pipelines.requestFilterTooltip', { name: requestName })} tall>
      <BranchMenuSearch bind:value={filter.requestQuery} />
      <FilterOption checked={pickedRequests === 0 && requestScope === null} onclick={allRequests}>{t('search.allBranches')}</FilterOption>
      <FilterOption checked={requestScope === 'requests'} onclick={() => pick({ kind: 'requests' })}>{t('pipelines.requestsOnly', { name: requestName })}</FilterOption>
      <FilterOption checked={requestScope === 'no-requests'} onclick={() => hideRequests(true)}>{t('pipelines.requestsHidden', { name: requestName })}</FilterOption>
      <div class="dd-sep"></div>
      {@render refOptions(requestMatches)}
    </FilterDropdown>
  {/if}

  <FilterDropdown fromLeft bind:open={filter.stateOpen} icon="codicon-list-filter" label={t('pipelines.stateFilter')} active={filter.states.size > 0} count={filter.states.size} {compact} tooltip={t('pipelines.stateFilter')}>
    <FilterOption checked={filter.states.size === 0} onclick={() => { filter.states = new Set(); }}>{t('reflog.filterAll')}</FilterOption>
    <div class="dd-sep"></div>
    {#each STATES as state (state)}
      <FilterOption checked={filter.states.has(state)} onclick={() => filter.toggleState(state)}>
        <PipelineIcon {state} decorative />{t(`pipelines.state.${state}`)}
      </FilterOption>
    {/each}
  </FilterDropdown>

  {#if remotes.length > 1}
    <FilterDropdown fromLeft bind:open={filter.remoteOpen} icon="codicon-cloud" label={remote ?? ''} active={false} tooltip={withRemoteAddress(t('createBranch.remote'), remote ?? '')}>
      {#each remotes as name (name)}
        <FilterOption checked={name === remote} onclick={() => pickRemote(name)} tooltip={remoteAddress(name)} {name} />
      {/each}
    </FilterDropdown>
  {/if}
</div>

<style>
  .search-bar { flex-wrap: wrap; }

  .search-line {
    flex: 0 0 100%;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .search-line :global(.search-row) { min-width: 0; }
</style>
