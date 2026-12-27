<script lang="ts">
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { leaveCopy } from '../../lib/leave-copy';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import CommitDetails from '../commit/CommitDetails.svelte';

  // App mounts the panel only for a comparison or a loaded selected commit
  // (its detailPanelOpen), so one of the two is always there to show.
  let commit = $derived(
    uiStore.selectedCommitHash
      ? commitStore.getCommit(uiStore.selectedCommitHash)
      : undefined
  );

  /** For `in:`, which knows an opened panel from one that comes back with its tab. */
  function riseIn(node: HTMLElement): { duration: number } {
    node.classList.add('motion-enter');
    return { duration: 0 };
  }
</script>

<!-- Not |global: it goes to another tab and comes back with the graph, at once. -->
<div class="bottom-panel motion-panel" in:riseIn out:leaveCopy>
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
