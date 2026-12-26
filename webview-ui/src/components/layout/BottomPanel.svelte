<script lang="ts">
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import CommitDetails from '../commit/CommitDetails.svelte';

  // App mounts the panel only for a comparison or a loaded selected commit
  // (its detailPanelOpen), so one of the two is always there to show.
  let commit = $derived(
    uiStore.selectedCommitHash
      ? commitStore.getCommit(uiStore.selectedCommitHash)
      : undefined
  );
</script>

<div class="bottom-panel motion-panel">
  {#if uiStore.comparing}
    <CommitDetails />
  {:else if commit}
    <CommitDetails {commit} />
  {/if}
</div>

<style>
  .bottom-panel {
    height: 100%;
    overflow-y: auto;
    background: var(--bg-primary);
  }
</style>
