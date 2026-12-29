<script lang="ts">
  import { fillAsHead } from '../../lib/actions/fill-as-head';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import type { Ref } from '../../lib/types';
  import { refBadgeColor, refBadgeIcons, refLabel, worktreeIconOf } from '../../lib/ref-badge';
  import { badgeLabel, remoteBranchTip, withRemoteAddress } from '../../lib/remote-address';
  import { checkoutProgress } from '../../lib/stores/checkout-progress.svelte';
  import { branchStore } from '../../lib/stores/branches.svelte';

  /** A read-only ref badge, as the details panel and the hover card show it.
   *  The graph draws its own, interactive one with the same colors: a branch
   *  takes `laneColor`, its commit's graph lane, when the commit is loaded. */
  interface Props {
    ref: Ref;
    laneColor?: string;
    /** A codicon in place of the type's. */
    icon?: string;
    /** The upstream on the same commit, shown as a cloud. */
    cloudUpstream?: string | null;
  }

  let { ref, laneColor, icon, cloudUpstream = null }: Props = $props();

  const worktree = $derived(worktreeIconOf(ref, branchStore.worktreeBranches));
</script>

<span
  class="ref-badge"
  class:badge-head={ref.type === 'head'}
  style="--badge-color: {refBadgeColor(ref, worktree, laneColor)};"
  use:fillAsHead={ref.type === 'head'}
  use:tooltip={ref.type === 'remote-branch' && ref.remote ? withRemoteAddress(refLabel(ref), ref.remote) : ifCut(refLabel(ref))}
>
  <span class="badge-mark">
    {#each icon ? [icon] : refBadgeIcons(ref, worktree, checkoutProgress.isFor(ref)) as name}<i class="codicon codicon-{name}"></i>{/each}
    {#if cloudUpstream}<i class="codicon codicon-cloud badge-cloud" role="img" aria-label={cloudUpstream} use:tooltip={remoteBranchTip(cloudUpstream)}></i>{/if}
  </span>
  <span class="ref-name truncate">{badgeLabel(ref)}</span>
</span>

<style>
  .ref-badge {
    max-width: 100%;
    cursor: default;
  }
</style>
