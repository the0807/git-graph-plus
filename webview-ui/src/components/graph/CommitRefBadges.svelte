<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { remoteBranchTip, withRemoteAddress } from '../../lib/remote-address';
  import type { GraphClicks } from '../../lib/graph-clicks';
  import { t } from '../../lib/i18n/index.svelte';
  import { graphRefBadges, isWorktreeRef, refBadgeColor, refLabel } from '../../lib/ref-badge';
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

  /** What a click does, and where a remote branch is. */
  function badgeTip(ref: Ref): string {
    const action = uiStore.dblClickCheckoutRefBadge && ref.type !== 'head' && ref.type !== 'stash'
      ? t('graph.dblClickCheckout', { ref: refLabel(ref) }) : '';
    return ref.type === 'remote-branch' && ref.remote ? withRemoteAddress(action || refLabel(ref), ref.remote) : action;
  }

  const worktreeBranches = $derived(branchStore.worktreeBranches);
</script>

{#each graphRefBadges(commit.refs, remoteFilter, name => localBranches.get(name)?.upstream) as { ref, cloudUpstream }}
    {@const isWtBranch = isWorktreeRef(ref, worktreeBranches)}
    {@const badgeColor = refBadgeColor(ref, isWtBranch, nodeColor)}
    {@const showCloudOnly = cloudUpstream !== null}
    {#if showCloudOnly}
      <span
        class="ref-badge badge-cloud-only"
        style="--badge-color: {badgeColor};"
        class:badge-head={ref.type === 'head'}
        class:badge-fixed={isWtBranch}
        use:tooltip={cloudUpstream ? remoteBranchTip(cloudUpstream) : ''}
        onclick={(e) => clicks.badge(e, ref)}
        ondblclick={(e) => clicks.badgeDouble(e, commit, ref)}
        role="button"
        tabindex={tabStop ? 0 : -1}
        onkeydown={(e) => clicks.badgeKey(e, ref)} onfocus={focus.badgeFocused} onblur={focus.badgeBlurred}
      >
        <i class="codicon codicon-cloud ref-icon"></i>
      </span>
    {/if}
    <span
      class="ref-badge"
      style="--badge-color: {badgeColor};{ref.type === 'stash' ? ' --fixed-tint: 28%;' : ''}"
      class:badge-fixed={ref.type === 'tag' || ref.type === 'stash' || isWtBranch}
      class:badge-head={ref.type === 'head'}
      class:badge-no-bar={showCloudOnly}
      data-drop-branch={ref.type === 'branch' || ref.type === 'head' ? ref.name : undefined}
      class:drag-over={drag.over === ref.name && (ref.type === 'branch' || ref.type === 'head')}
      onpointerdown={(e) => { if (ref.type === 'branch' || ref.type === 'head') drag.pointerDown(e, ref.name); }}
      use:tooltip={badgeTip(ref)}
      onclick={(e) => clicks.badge(e, ref)}
      ondblclick={(e) => clicks.badgeDouble(e, commit, ref)}
      role="button"
      tabindex={tabStop ? 0 : -1}
      onkeydown={(e) => clicks.badgeKey(e, ref)} onfocus={focus.badgeFocused} onblur={focus.badgeBlurred}
    >
      {#if ref.type === 'head'}
        <i class="codicon codicon-check ref-icon"></i>
        {#if worktreeBranches.has(ref.name)}<i class="codicon codicon-worktree ref-icon"></i>{/if}
        {ref.name}
      {:else if ref.type === 'remote-branch'}
        <i class="codicon codicon-cloud ref-icon"></i>
        {ref.remote}/{ref.name}
      {:else if ref.type === 'tag'}
        <i class="codicon codicon-tag ref-icon"></i>
        {ref.name}
      {:else if ref.type === 'stash'}
        <i class="codicon codicon-archive ref-icon"></i>
        {ref.name}
      {:else}
        {#if (ref.type === 'branch') && worktreeBranches.has(ref.name)}<i class="codicon codicon-worktree ref-icon"></i>{/if}
        {ref.name}
      {/if}
    </span>
  {/each}

<style>
  /* ---- Ref badges ----
     Branches carry their color through a solid left accent bar (the same color
     as the commit dot, drawn as a ::before so it follows the badge's rounded
     corners cleanly instead of a mismatched thick border) over a neutral fill,
     so a branch's badge color is legible regardless of color vision. Three
     levels of emphasis share this one visual language: regular branch (no fill)
     < tag/stash/worktree (light tint) < current branch (strong tint + bold).
     The bar width is user-configurable via --badge-bar-width (see
     gitGraphPlus.branchBadgeBarThickness). */
  /* While a branch label is dragged, show the grabbing cursor everywhere. */
  :global(body.branch-dragging),
  :global(body.branch-dragging *) {
    cursor: grabbing !important;
  }

  /* Drag-over target uses the same subtle fill as hover. */
  .ref-badge.drag-over {
    box-shadow: inset 0 0 0 100px rgba(255, 255, 255, 0.12);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .ref-badge.drag-over {
    box-shadow: inset 0 0 0 100px rgba(0, 0, 0, 0.06);
  }

  /* Graph size and behavior; the look is the shared .ref-badge (shared.css). */
  .ref-badge {
    gap: 3px;
    padding: 1px 7px 1px calc(var(--badge-bar-width, 4px) + 6px);
    font-size: 0.95em;
    flex-shrink: 0;
    line-height: 17px;
    cursor: pointer;
    transition: box-shadow 0.1s;
  }

  /* No ring from :focus-visible, only from the keyboard (data-focus-ring).
     Otherwise clicking a badge and then
     pressing Esc flips it into :focus-visible, drawing an unwanted outline. */
  .ref-badge:focus-visible { outline: none; }

  .ref-badge:global([data-focus-ring]) {
    outline: 1px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: -1px;
  }

  /* Only the current-branch check mark gets a heavier stroke for emphasis.
     Other icons (cloud/worktree/tag/…) keep their normal weight — a text-stroke
     on those glyphs reads as a rendering glitch rather than emphasis. */
  .ref-badge.badge-head .ref-icon.codicon-check {
    -webkit-text-stroke: 1px currentColor;
  }

  /* Paired local badge whose colored bar lives on the cloud companion instead. */
  .ref-badge.badge-no-bar {
    padding-left: 7px;
  }

  .ref-badge.badge-no-bar::before {
    content: none;
  }

  .badge-cloud-only {
    padding: 1px 5px 1px calc(var(--badge-bar-width, 4px) + 4px);
    height: calc(17px + 2px + 2px); /* line-height + padding top/bottom + border */
    box-sizing: border-box;
  }

  /* Pull the local name badge closer to its cloud companion: tightens the
     .col-message flex gap (5px) down to 2px for this pair only, so the two
     read as a single unit. */
  .badge-cloud-only + .ref-badge {
    margin-left: -3px;
  }

  /* Hover highlight: a translucent inset overlay painted below the text and the
     accent bar, so it stays visible even on the near-transparent regular-branch
     fill while preserving each badge's tint. Cloud pairs highlight as a unit:
     hovering either the cloud companion or the local name badge highlights both
     (:hover covers the directly-hovered one; the other two selectors cover its
     paired sibling in each direction). */
  .ref-badge:hover,
  .badge-cloud-only:hover + .ref-badge,
  .badge-cloud-only:has(+ .ref-badge:hover) {
    box-shadow: inset 0 0 0 100px rgba(255, 255, 255, 0.12);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .ref-badge:hover,
  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .badge-cloud-only:hover + .ref-badge,
  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .badge-cloud-only:has(+ .ref-badge:hover) {
    box-shadow: inset 0 0 0 100px rgba(0, 0, 0, 0.06);
  }
</style>
