<script lang="ts">
  // The search box at the top of a FilterDropdown that lists branches.
  import { onMount } from 'svelte';
  import { t } from '../../lib/i18n/index.svelte';

  let { value = $bindable() }: { value: string } = $props();

  let input: HTMLInputElement | undefined = $state();
  onMount(() => {
    input?.focus();
    // However the menu closes, it opens with the whole list.
    return () => { value = ''; };
  });
</script>

<div class="branch-search-wrap">
  <input
    class="menu-search-input"
    type="text"
    bind:this={input}
    bind:value
    placeholder={t('search.filterBranches')}
    autocomplete="off"
  />
</div>

<style>
  .branch-search-wrap {
    padding: 0.2rem 0.2rem 0.6rem;
    margin-bottom: 0.4rem;
    border-bottom: 1px solid var(--border-color);
  }
</style>
