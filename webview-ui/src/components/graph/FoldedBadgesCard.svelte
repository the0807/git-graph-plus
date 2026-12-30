<script lang="ts">
  import { untrack } from 'svelte';
  import { dismissOutside } from '../../lib/actions/dismiss-outside';
  import { cardPlace } from '../../lib/card-place';
  import type { GraphClicks } from '../../lib/graph-clicks';
  import { t } from '../../lib/i18n/index.svelte';
  import { leaveCopy } from '../../lib/leave-copy';
  import { menuItemForKey } from '../../lib/menu-keys';
  import { refKey } from '../../lib/ref-badge';
  import { badgeCard } from '../../lib/stores/badge-card.svelte';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import type { Commit } from '../../lib/types';
  import type { BranchDrag } from '../../lib/utils/branch-drag.svelte';
  import type { GraphFocus } from '../../lib/utils/graph-focus.svelte';
  import { afterTick } from '../../lib/utils/surface';
  import GraphRefBadge from './GraphRefBadge.svelte';

  // The badges a count on a row stands for (FoldedBadgeCount). They do what
  // they would on the row.

  interface Props {
    clicks: GraphClicks;
    focus: GraphFocus;
    drag: BranchDrag;
    onContextMenu: (e: MouseEvent, commit: Commit) => void;
  }

  let { clicks, focus, drag, onContextMenu }: Props = $props();

  const at = $derived(badgeCard.at);
  let card = $state.raw<HTMLElement>();
  let height = $state(0);
  let width = $state(0);
  /** As under a button with a menu: what is in the card is used, too. */
  const GAP = 4;
  const place = $derived(at && cardPlace(at.anchor, { width, height }, GAP));

  // New commits above the row move it.
  $effect(() => {
    void commitStore.commits;
    afterTick(() => badgeCard.follow());
  });

  // Not again as the card follows its row.
  const openedByKey = $derived(at?.byKey ? at.key : null);
  $effect(() => {
    if (openedByKey) untrack(() => badges()[0]?.focus({ preventScroll: true }));
  });

  const badges = () => [...card?.querySelectorAll<HTMLElement>('.graph-badge') ?? []];
  const onBadge = (e: Event) => (e.target as Element).closest('.graph-badge') !== null;

  function close() {
    const count = at?.count.element;
    const hadFocus = card?.contains(document.activeElement);
    badgeCard.dismiss();
    if (hadFocus) count?.focus({ preventScroll: true });
  }

  /** A press on its own count is to open it. */
  function pressedOutside() {
    if (!at?.count.element.matches(':hover')) badgeCard.dismiss();
  }

  function onScroll(e: Event) {
    if (at && !card?.contains(e.target as Node)) badgeCard.dismiss();
  }

  // Before the graph's and the app's own Esc.
  function onWindowKey(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !at) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }

  /** Used, the card has done its part. Seen before the badge, which keeps the
   *  event to itself, and done after it: in a task of its own, as the browser
   *  runs microtasks between two handlers of one event. */
  function onUsed(e: MouseEvent | KeyboardEvent) {
    if (onBadge(e) && (!('key' in e) || e.key === 'Enter' || e.key === ' ')) setTimeout(close);
  }

  function onkeydown(e: KeyboardEvent) {
    if (!at) return;
    const { commit } = at.count;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      // As on the row: the key of a badge that does nothing itself is the row's.
      clicks.rowKey(e, commit);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      close();
    } else {
      const next = menuItemForKey(e.key, badges(), document.activeElement as HTMLElement | null);
      if (!next) return;
      e.preventDefault();
      next.focus();
    }
    // Not for the graph, which moves its selection with the same keys.
    e.stopPropagation();
  }

  function openMenu(e: MouseEvent) {
    if (!at) return;
    const { commit, element } = at.count;
    // The menu gives the focus back to what had it, and the card goes.
    if (card?.contains(document.activeElement)) element.focus({ preventScroll: true });
    onContextMenu(e, commit);
  }
</script>

<svelte:window onkeydowncapture={onWindowKey} onscrollcapture={onScroll} onresize={badgeCard.dismiss} />

{#if at && place}
  {@const { commit, kind, nodeColor } = at.count}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    bind:this={card}
    class="badge-card card-surface motion-popup"
    class:motion-up={!place.below}
    out:leaveCopy
    role="group"
    aria-label={t(`graph.hiddenRefs.${kind}`, { count: at.count.badges.length })}
    bind:offsetHeight={height}
    bind:offsetWidth={width}
    style={place.style}
    onmouseenter={badgeCard.stay}
    onmouseleave={badgeCard.leave}
    onclick={(e) => { if (onBadge(e)) clicks.row(commit, e); }}
    ondblclick={(e) => { if (onBadge(e)) clicks.rowDouble(commit); }}
    ondblclickcapture={onUsed}
    onkeydowncapture={onUsed}
    oncontextmenu={openMenu}
    {onkeydown}
    use:dismissOutside={pressedOutside}
  >
    {#each at.count.badges as badge (refKey(badge.ref))}
      <GraphRefBadge {commit} {badge} {nodeColor} tabStop={false} {clicks} {focus} {drag} />
    {/each}
  </div>
{/if}

<style>
  .badge-card {
    position: fixed;
    z-index: 2000;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.6rem;
    max-width: min(36rem, calc(100vw - 2rem));
    max-height: 26rem;
    padding: 1.2rem;
    overflow-y: auto;
    font-size: var(--text-base);
    user-select: none;
  }
</style>
