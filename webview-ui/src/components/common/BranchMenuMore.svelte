<script lang="ts">
  // Says how many of a menu's branches are past BRANCH_MENU_LIMIT, if any.
  import { t } from '../../lib/i18n/index.svelte';
  import { BRANCH_MENU_LIMIT } from '../../lib/branch-menu';

  let { total }: { total: number } = $props();
</script>

{#if total > BRANCH_MENU_LIMIT}
  <div class="dd-more">{t('search.moreBranches', { count: total - BRANCH_MENU_LIMIT })}</div>
{/if}

<style>
  .dd-more {
    padding: 0.3rem 1rem;
    color: var(--text-secondary);
    font-style: italic;
  }
</style>
