<script lang="ts">
  import { cardOnHover } from '../../lib/actions/card-on-hover';
  import type { FoldedBadges } from '../../lib/badge-fold';
  import type { GraphClicks } from '../../lib/graph-clicks';
  import { badgeHeight } from '../../lib/graph-viewport';
  import { t } from '../../lib/i18n/index.svelte';
  import { refBadgeColor, refBadgeIcons, worktreeIconOf } from '../../lib/ref-badge';
  import { badgeCard, COUNT_ATTRIBUTE } from '../../lib/stores/badge-card.svelte';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { checkoutProgress } from '../../lib/stores/checkout-progress.svelte';
  import type { Commit } from '../../lib/types';
  import type { GraphFocus } from '../../lib/utils/graph-focus.svelte';

  // How many badges of a kind a row has no room for. They are in its card
  // (FoldedBadgesCard).

  interface Props {
    commit: Commit;
    folded: FoldedBadges;
    nodeColor: string;
    tabStop: boolean;
    clicks: GraphClicks;
    focus: GraphFocus;
  }

  let { commit, folded, nodeColor, tabStop, clicks, focus }: Props = $props();

  let element = $state.raw<HTMLElement>();
  const key = $derived(`${commit.hash}:${folded.kind}`);
  const first = $derived(folded.badges[0].ref);
  const worktree = $derived(worktreeIconOf(first, branchStore.worktreeBranches));
  const checkingOut = $derived(folded.badges.some(({ ref }) => checkoutProgress.isFor(ref)));

  $effect(() => {
    if (!element) return;
    const el = element;
    return badgeCard.add(key, {
      element: el,
      get commit() { return commit; },
      get nodeColor() { return nodeColor; },
      get kind() { return folded.kind; },
      get badges() { return folded.badges; },
    });
  });

  function onclick(e: MouseEvent) {
    if (clicks.passesToRow(e)) return;
    e.stopPropagation();
    badgeCard.open(key);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    badgeCard.open(key, true);
  }
</script>

<span
  bind:this={element}
  class="ref-badge graph-badge"
  style="--badge-color: {refBadgeColor(first, worktree, nodeColor)}; --badge-line: {badgeHeight() - 2}px;"
  {...{ [COUNT_ATTRIBUTE]: key }}
  use:cardOnHover={{ card: badgeCard, hash: key }}
  {onclick}
  ondblclick={(e) => { if (!clicks.passesToRow(e)) e.stopPropagation(); }}
  {onkeydown}
  role="button"
  aria-label={t(`graph.hiddenRefs.${folded.kind}`, { count: folded.badges.length })}
  aria-haspopup="true"
  aria-expanded={badgeCard.at?.key === key}
  aria-busy={checkingOut}
  tabindex={tabStop ? 0 : -1}
  onfocus={focus.badgeFocused}
  onblur={focus.badgeBlurred}
>
  <span class="badge-mark">
    {#each refBadgeIcons(first, worktree, checkingOut) as name}<i class="codicon codicon-{name}"></i>{/each}
  </span>
  <span class="ref-name">+{folded.badges.length}</span>
</span>

<style>
  .ref-name { font-variant-numeric: tabular-nums; }
</style>
