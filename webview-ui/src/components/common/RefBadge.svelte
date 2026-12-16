<script lang="ts">
  import type { Ref } from '../../lib/types';
  import { isWorktreeRef, refBadgeColor, refLabel } from '../../lib/ref-badge';
  import { branchStore } from '../../lib/stores/branches.svelte';

  /** A read-only ref badge, as the details panel and the hover card show it.
   *  The graph draws its own, interactive one with the same colors. */
  let { ref }: { ref: Ref } = $props();

  const worktree = $derived(isWorktreeRef(ref, branchStore.worktreeBranches));
</script>

<span
  class="ref-badge"
  class:badge-fixed={ref.type === 'tag' || worktree}
  class:badge-head={ref.type === 'head'}
  style="--badge-color: {refBadgeColor(ref, worktree)};"
>
  {#if ref.type === 'remote-branch'}
    <i class="codicon codicon-cloud ref-icon"></i>
  {:else if ref.type === 'tag'}
    <i class="codicon codicon-tag ref-icon"></i>
  {/if}
  <span class="ref-name">{refLabel(ref)}</span>
</span>

<style>
  .ref-badge {
    gap: 4px;
    max-width: 100%;
    line-height: 1.4;
    cursor: default;
  }

  .ref-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ref-icon {
    font-size: 1em;
    flex-shrink: 0;
    line-height: 1;
  }
</style>
