<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import type { Ref } from '../../lib/types';
  import { isWorktreeRef, refBadgeColor, refLabel } from '../../lib/ref-badge';
  import { withRemoteAddress } from '../../lib/remote-address';
  import { branchStore } from '../../lib/stores/branches.svelte';

  /** A read-only ref badge, as the details panel and the hover card show it.
   *  The graph draws its own, interactive one with the same colors: a branch
   *  takes `laneColor`, its commit's graph lane, when the commit is loaded. */
  let { ref, laneColor, icon }: { ref: Ref; laneColor?: string; /** A codicon in place of the type's. */ icon?: string } = $props();

  const worktree = $derived(isWorktreeRef(ref, branchStore.worktreeBranches));
</script>

<span
  class="ref-badge"
  class:badge-fixed={ref.type === 'tag' || worktree}
  class:badge-head={ref.type === 'head'}
  style="--badge-color: {refBadgeColor(ref, worktree, laneColor)};"
  use:tooltip={ref.type === 'remote-branch' && ref.remote ? withRemoteAddress(refLabel(ref), ref.remote) : ''}
>
  {#if icon}
    <i class="codicon codicon-{icon} ref-icon"></i>
  {:else if ref.type === 'remote-branch'}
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
</style>
