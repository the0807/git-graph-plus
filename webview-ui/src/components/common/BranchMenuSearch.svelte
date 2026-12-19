<script lang="ts">
  // The search box at the top of a FilterDropdown that lists branches.
  import { t } from '../../lib/i18n/index.svelte';

  let { value = $bindable() }: { value: string } = $props();
</script>

<div class="branch-search-wrap">
  <input
    class="menu-search-input"
    type="text"
    bind:value
    placeholder={t('search.filterBranches')}
    autocomplete="off"
  />
</div>

<style>
  .branch-search-wrap {
    padding: 6px 8px 4px;
    border-bottom: 1px solid var(--border-color);
  }
</style>
