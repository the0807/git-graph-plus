<script lang="ts">
  import { fillAsHead } from '../../lib/actions/fill-as-head';
  import { checkoutProgress } from '../../lib/stores/checkout-progress.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { badgeLabel, cloudLabel, cloudTip, withRemoteAddress } from '../../lib/remote-address';
  import type { GraphClicks } from '../../lib/graph-clicks';
  import { badgeHeight } from '../../lib/graph-viewport';
  import { t } from '../../lib/i18n/index.svelte';
  import { graphRefBadges, refBadgeColor, refBadgeIcons, refKey, refLabel, worktreeIconOf } from '../../lib/ref-badge';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { BranchInfo, Commit, Ref } from '../../lib/types';
  import type { BranchDrag } from '../../lib/utils/branch-drag.svelte';
  import type { GraphFocus } from '../../lib/utils/graph-focus.svelte';

  // The ref badges of a commit's row.

  interface Props {
    commit: Commit;
    /** The color of the commit's dot, which its branch badges take. */
    nodeColor: string;
    localBranches: ReadonlyMap<string, BranchInfo>;
    remoteFilter: string[];
    /** Whether the row is the graph's tab stop: then its badges are too. */
    tabStop: boolean;
    clicks: GraphClicks;
    focus: GraphFocus;
    drag: BranchDrag;
  }

  let { commit, nodeColor, localBranches, remoteFilter, tabStop, clicks, focus, drag }: Props = $props();

  /** The whole name, once the badge runs out of the column. */
  const ifOutOfColumn = (name: string) => (badge: HTMLElement): string | undefined => {
    const column = badge.parentElement;
    return column && badge.getBoundingClientRect().right > column.getBoundingClientRect().right ? name : undefined;
  };

  /** What a click does, and where a remote branch is. */
  function badgeTip(ref: Ref) {
    const action = uiStore.dblClickCheckoutRefBadge && ref.type !== 'head' && ref.type !== 'stash'
      ? t('graph.dblClickCheckout', { ref: refLabel(ref) }) : '';
    if (ref.type === 'remote-branch' && ref.remote) return withRemoteAddress(action || refLabel(ref), ref.remote);
    return action || ifOutOfColumn(refLabel(ref));
  }

  const worktreeBranches = $derived(branchStore.worktreeBranches);
</script>

{#each graphRefBadges(commit.refs, remoteFilter, name => localBranches.get(name)?.upstream, branchStore) as { ref, cloud } (refKey(ref))}
    {@const worktree = worktreeIconOf(ref, worktreeBranches)}
    {@const checkingOut = checkoutProgress.isFor(ref)}
    <span
      class="ref-badge"
      style="--badge-color: {refBadgeColor(ref, worktree, nodeColor)}; --badge-line: {badgeHeight() - 2}px;"
      class:badge-head={ref.type === 'head'}
      data-drop-branch={ref.type === 'branch' || ref.type === 'head' ? ref.name : undefined}
      class:drag-over={drag.over === ref.name && (ref.type === 'branch' || ref.type === 'head')}
      onpointerdown={(e) => { if (ref.type === 'branch' || ref.type === 'head') drag.pointerDown(e, ref.name); }}
      use:fillAsHead={ref.type === 'head'}
      use:tooltip={badgeTip(ref)}
      onclick={(e) => clicks.badge(e, ref)}
      ondblclick={(e) => clicks.badgeDouble(e, commit, ref)}
      role="button"
      aria-busy={checkingOut}
      tabindex={tabStop ? 0 : -1}
      onkeydown={(e) => clicks.badgeKey(e, ref)} onfocus={focus.badgeFocused} onblur={focus.badgeBlurred}
    >
      <span class="badge-mark">
        {#each refBadgeIcons(ref, worktree, checkingOut) as name}<i class="codicon codicon-{name}"></i>{/each}
        {#if cloud}<i class="codicon codicon-cloud badge-cloud" role="img" aria-label={cloudLabel(cloud)} use:tooltip={cloudTip(cloud)}></i>{/if}
      </span>
      <span class="ref-name">{badgeLabel(ref)}</span>
    </span>
  {/each}

<style>
  /* Graph size and behavior; the look is the shared .ref-badge (shared.css). */
  .ref-badge {
    font-size: 0.95em;
    flex-shrink: 0;
    cursor: pointer;
    transition: --badge-over var(--motion-hover);
  }

  /* The nearest size that leaves whole pixels, not the next larger one as in
     shared.css: that would fill a badge this low. */
  @supports (height: round(down, 1em, 1px)) {
    .ref-badge .badge-mark .codicon {
      font-size: calc(var(--badge-inner) - 2 * round((var(--badge-inner) - 1em) / 2, 1px));
    }
  }

  /* No ring from :focus-visible, only from the keyboard (data-focus-ring).
     Otherwise clicking a badge and then
     pressing Esc flips it into :focus-visible, drawing an unwanted outline. */
  .ref-badge:focus-visible { outline: none; }

  /* A drag over the badge looks as the mouse does. */
  .ref-badge:is(:hover, .drag-over) {
    --badge-over: rgba(255, 255, 255, 0.2);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .ref-badge:is(:hover, .drag-over) {
    --badge-over: rgba(0, 0, 0, 0.12);
  }

  :global(body.vscode-high-contrast) .ref-badge:is(:hover, .drag-over) {
    outline: 1px dashed var(--vscode-contrastActiveBorder, transparent);
    outline-offset: 1px;
  }

  /* Outside the badge: its own color can be the ring's. */
  .ref-badge.ref-badge:global([data-focus-ring]) {
    outline: 2px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: 1px;
  }
</style>
