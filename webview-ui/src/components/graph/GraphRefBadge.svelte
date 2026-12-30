<script lang="ts">
  import { fillAsHead } from '../../lib/actions/fill-as-head';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import type { GraphClicks } from '../../lib/graph-clicks';
  import { badgeHeight } from '../../lib/graph-viewport';
  import { t } from '../../lib/i18n/index.svelte';
  import { refBadgeColor, refBadgeIcons, refLabel, worktreeIconOf, type GraphRefBadge } from '../../lib/ref-badge';
  import { badgeLabel, cloudLabel, cloudTip, withRemoteAddress } from '../../lib/remote-address';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { checkoutProgress } from '../../lib/stores/checkout-progress.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { Commit } from '../../lib/types';
  import type { BranchDrag } from '../../lib/utils/branch-drag.svelte';
  import type { GraphFocus } from '../../lib/utils/graph-focus.svelte';

  // A ref badge that can be used: on a graph row, and in the card of those folded there.

  interface Props {
    commit: Commit;
    badge: GraphRefBadge;
    /** The color of the commit's dot, which its branch badges take. */
    nodeColor: string;
    /** In pixels, to cut the name to; as wide as it needs without it. */
    width?: number | null;
    tabStop: boolean;
    clicks: GraphClicks;
    focus: GraphFocus;
    drag: BranchDrag;
  }

  let { commit, badge, nodeColor, width = null, tabStop, clicks, focus, drag }: Props = $props();

  const ref = $derived(badge.ref);
  const cloud = $derived(badge.cloud);
  const worktree = $derived(worktreeIconOf(ref, branchStore.worktreeBranches));
  const checkingOut = $derived(checkoutProgress.isFor(ref));
  /** The branch it is, for a drag. */
  const branch = $derived(ref.type === 'branch' || ref.type === 'head' ? ref.name : undefined);

  /** What a click does, and where a remote branch is. */
  const tip = $derived.by(() => {
    const action = uiStore.dblClickCheckoutRefBadge && ref.type !== 'head' && ref.type !== 'stash'
      ? t('graph.dblClickCheckout', { ref: refLabel(ref) }) : '';
    if (ref.type === 'remote-branch' && ref.remote) return withRemoteAddress(action || refLabel(ref), ref.remote);
    return action || ifCut(refLabel(ref));
  });
</script>

<span
  class="ref-badge graph-badge"
  style="--badge-color: {refBadgeColor(ref, worktree, nodeColor)}; --badge-line: {badgeHeight() - 2}px;{width === null ? '' : ` width: ${width}px;`}"
  class:badge-head={ref.type === 'head'}
  data-drop-branch={branch}
  class:drag-over={branch !== undefined && drag.over === branch}
  onpointerdown={(e) => { if (branch !== undefined) drag.pointerDown(e, branch); }}
  use:fillAsHead={ref.type === 'head'}
  use:tooltip={tip}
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

<style>
  /* Graph size and behavior; the look is the shared .ref-badge (shared.css).
     The counts of folded badges (FoldedBadgeCount) have it too. */
  :global(.graph-badge) {
    font-size: 0.95em;
    flex-shrink: 0;
    max-width: 100%;
    box-sizing: border-box;
    cursor: pointer;
    transition: --badge-over var(--motion-hover);
  }

  /* One long name would push out the other badges. The card has more of it. */
  :global(.commit-row .graph-badge) { max-width: min(20rem, 100%); }

  .ref-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* The nearest size that leaves whole pixels, not the next larger one as in
     shared.css: that would fill a badge this low. */
  @supports (height: round(down, 1em, 1px)) {
    :global(.ref-badge.graph-badge .badge-mark .codicon[class*='codicon-']) {
      font-size: calc(var(--badge-inner) - 2 * round((var(--badge-inner) - 1em) / 2, 1px));
    }
  }

  /* No ring from :focus-visible, only from the keyboard (data-focus-ring).
     Otherwise clicking a badge and then
     pressing Esc flips it into :focus-visible, drawing an unwanted outline. */
  :global(.graph-badge:focus-visible) { outline: none; }

  /* A drag over the badge looks as the mouse does. */
  :global(.graph-badge:is(:hover, .drag-over, [aria-expanded='true'])) {
    --badge-over: rgba(255, 255, 255, 0.2);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light) .graph-badge:is(:hover, .drag-over, [aria-expanded='true'])) {
    --badge-over: rgba(0, 0, 0, 0.12);
  }

  :global(body.vscode-high-contrast .graph-badge:is(:hover, .drag-over, [aria-expanded='true'])) {
    outline: 1px dashed var(--vscode-contrastActiveBorder, transparent);
    outline-offset: 1px;
  }

  /* Outside the badge: its own color can be the ring's. */
  :global(.ref-badge.graph-badge[data-focus-ring]) {
    outline: 2px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: 1px;
  }
</style>
