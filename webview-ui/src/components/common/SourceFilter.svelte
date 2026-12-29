<script lang="ts">
  import { remoteAddress } from '../../lib/remote-address';
  // Which sources (local, each remote) the graph shows.
  import { LOCAL_SOURCE } from '../../../../src/git/source-filter';
  import { t } from '../../lib/i18n/index.svelte';
  import FilterDropdown from './FilterDropdown.svelte';
  import FilterOption from './FilterOption.svelte';

  interface Props {
    open: boolean;
    remotes: string[];
    remoteFilter: string[];
    onChange: (filter: string[]) => void;
  }

  let { open = $bindable(), remotes, remoteFilter, onChange }: Props = $props();

  const filterActive = $derived(remoteFilter.length > 0);

  function toggleFilter(value: string) {
    const next = remoteFilter.includes(value)
      ? remoteFilter.filter(v => v !== value)
      : [...remoteFilter, value];
    onChange(next);
  }

  function clearFilter() {
    open = false;
    onChange([]);
  }
</script>

<FilterDropdown bind:open icon="codicon-list-filter" label={t('search.sourceFilter')} active={filterActive} count={remoteFilter.length} tooltip={t('search.sourceFilterTooltip')}>
  <FilterOption checked={!filterActive} onclick={clearFilter}>
    {t('search.allBranches')}
  </FilterOption>
  <div class="menu-line"></div>
  <FilterOption checked={remoteFilter.includes(LOCAL_SOURCE)} onclick={() => toggleFilter(LOCAL_SOURCE)}>
    {t('search.local')}
  </FilterOption>
  {#if remotes.length > 0}
    <div class="menu-line"></div>
    {#each remotes as remote}
      <FilterOption checked={remoteFilter.includes(remote)} onclick={() => toggleFilter(remote)} tooltip={remoteAddress(remote)}>
        <span class="remote-name"><i class="codicon codicon-cloud remote-icon"></i>{remote}</span>
      </FilterOption>
    {/each}
  {/if}
</FilterDropdown>

<style>
  .remote-name {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .remote-icon {
    font-size: var(--text-base);
  }
</style>
