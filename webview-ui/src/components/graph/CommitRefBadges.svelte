<script lang="ts">
  import { badgeKind, foldBadges, groupBadges, measureRow, type RowWidths } from '../../lib/badge-fold';
  import { requestOf, wantRequest } from '../../lib/branch-request';
  import type { GraphClicks } from '../../lib/graph-clicks';
  import { graphRefBadges, refKey, worktreeIconOf } from '../../lib/ref-badge';
  import { badgeLabel } from '../../lib/remote-address';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { graphViewStore } from '../../lib/stores/graph-view';
  import { slideBeside } from '../../lib/slide-beside';
  import type { LocalBranch, Commit, Ref } from '../../lib/types';
  import { scaled } from '../../lib/ui-scale.svelte';
  import type { BranchDrag } from '../../lib/utils/branch-drag.svelte';
  import type { GraphFocus } from '../../lib/utils/graph-focus.svelte';
  import FoldedBadgeCount from './FoldedBadgeCount.svelte';
  import GraphRefBadge from './GraphRefBadge.svelte';

  // The ref badges of a commit's row: those it has room for, and a count of the
  // others by their kind.

  interface Props {
    commit: Commit;
    /** The color of the commit's dot, which its branch badges take. */
    nodeColor: string;
    localBranches: ReadonlyMap<string, LocalBranch>;
    remoteFilter: string[];
    /** Whether the row is the graph's tab stop: then its badges are too. */
    tabStop: boolean;
    /** The message column they are in, and the width of its content. */
    column: HTMLElement | undefined;
    room: number;
    /** Tells apart what else in the column takes room, the title among it. */
    beside: string;
    clicks: GraphClicks;
    focus: GraphFocus;
    drag: BranchDrag;
  }

  let { commit, nodeColor, localBranches, remoteFilter, tabStop, column, room, beside, clicks, focus, drag }: Props = $props();

  const badges = $derived(graphRefBadges(commit.refs, remoteFilter, name => localBranches.get(name)?.upstream, branchStore));
  const kindOf = (ref: Ref) => badgeKind(ref, worktreeIconOf(ref, branchStore.worktreeBranches));

  // Those folded too: their count's card shows it.
  $effect(() => {
    const gone = badges.map(({ ref }) => wantRequest(ref, commit.hash));
    return () => { for (const leave of gone) leave(); };
  });

  /** Which badges have a pull request's icon, which takes room. */
  const requests = $derived(badges.map(({ ref }) => (requestOf(ref, commit.hash) ? refKey(ref) : '')).join());
  let shownRequests: string | null = null;
  $effect.pre(() => {
    // Two moves of the same message would pull it back and forth.
    if (column && shownRequests !== null && shownRequests !== requests && !graphViewStore.moving) slideBeside(column);
    shownRequests = requests;
  });

  /** What the widths depend on. A log that is read again and has the same keeps them. */
  const content = $derived(JSON.stringify([scaled(100), beside, badges.map(({ ref, cloud }) => [ref.type, badgeLabel(ref), !!cloud]), requests]));
  let measured = $state.raw<{ content: string; widths: RowWidths } | null>(null);
  // Until they are known all badges are drawn, which is what they are read
  // from: before the browser paints, so that is never seen.
  const known = $derived(measured?.content === content ? measured.widths : null);
  $effect(() => {
    if (!known && column && badges.length > 0) measured = { content, widths: measureRow(column) };
  });

  const fold = $derived(known ? foldBadges(known, badges.map(({ ref }) => kindOf(ref)), room) : { shown: badges.length, firstWidth: null });
</script>

{#each badges.slice(0, fold.shown) as badge, i (refKey(badge.ref))}
  <GraphRefBadge {commit} {badge} {nodeColor} width={i === 0 ? fold.firstWidth : null} {tabStop} {clicks} {focus} {drag} />
{/each}
{#each groupBadges(badges.slice(fold.shown), kindOf) as folded (folded.kind)}
  <FoldedBadgeCount {commit} {folded} {nodeColor} {tabStop} {clicks} {focus} />
{/each}
