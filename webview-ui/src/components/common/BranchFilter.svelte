<script lang="ts">
  // Which branches the graph shows, of the sources it shows.
  import { CHECKED_OUT, LOCAL_SOURCE } from '../../../../src/git/source-filter';
  import { BRANCH_MENU_LIMIT, filterBranchesByName } from '../../lib/branch-menu';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { remoteAddress } from '../../lib/remote-address';
  import type { BranchInfo } from '../../lib/types';
  import BranchMenuMore from './BranchMenuMore.svelte';
  import BranchMenuSearch from './BranchMenuSearch.svelte';
  import FilterDropdown from './FilterDropdown.svelte';
  import FilterOption from './FilterOption.svelte';

  interface Props {
    open: boolean;
    branches: BranchInfo[];
    branchFilter: string[];
    remoteFilter: string[];
    onChange: (filter: string[]) => void;
  }

  let { open = $bindable(), branches, branchFilter, remoteFilter, onChange }: Props = $props();

  let branchQuery = $state('');
  const branchFilterActive = $derived(branchFilter.length > 0);

  const localInSource = $derived(remoteFilter.length === 0 || remoteFilter.includes(LOCAL_SOURCE));
  // With those under `refs/remotes/` that have no remote: no other section has them.
  const localBranches = $derived(localInSource ? branches.filter(b => !b.remote) : []);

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

  const branchSections = $derived([
    { remote: null as string | null, branches: filterBranchesByName(localBranches, branchQuery) },
    ...[...remoteBranchGroups].map(([remote, list]) => ({ remote: remote as string | null, branches: filterBranchesByName(list, branchQuery) })),
  ].filter(s => s.branches.length > 0));
  const branchFilterSet = $derived(new Set(branchFilter));

  function toggleBranch(fullName: string) {
    const next = branchFilter.includes(fullName)
      ? branchFilter.filter(v => v !== fullName)
      : [...branchFilter, fullName];
    onChange(next);
  }

  function clearBranchFilter() {
    open = false;
    branchQuery = '';
    onChange([]);
  }
</script>

<FilterDropdown bind:open icon="codicon-git-branch" label={t('search.branchFilter')} active={branchFilterActive} count={branchFilter.length} tooltip={t('search.branchFilterTooltip')} tall>
  <BranchMenuSearch bind:value={branchQuery} />
  <FilterOption checked={!branchFilterActive} onclick={clearBranchFilter}>
    {t('search.allBranches')}
  </FilterOption>
  {#if localInSource}
    <FilterOption checked={branchFilterSet.has(CHECKED_OUT)} onclick={() => toggleBranch(CHECKED_OUT)}>
      {t('search.currentBranch')}
    </FilterOption>
  {/if}
  {#each branchSections as section (section.remote ?? '')}
    <div class="menu-line"></div>
    <div class="dd-section-header" use:tooltip={section.remote === null ? '' : remoteAddress(section.remote)}>
      {#if section.remote === null}
        {t('search.local')}
      {:else}
        <i class="codicon codicon-cloud remote-icon"></i>{section.remote}
      {/if}
    </div>
    {#each section.branches.slice(0, BRANCH_MENU_LIMIT) as b (b.name)}
      <FilterOption checked={branchFilterSet.has(b.name)} onclick={() => toggleBranch(b.name)} name={b.name} />
    {/each}
    <BranchMenuMore total={section.branches.length} />
  {/each}
</FilterDropdown>

<style>
  .remote-icon {
    font-size: var(--text-base);
  }

  .dd-section-header {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.3rem 1rem;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
    cursor: default;
  }
</style>
