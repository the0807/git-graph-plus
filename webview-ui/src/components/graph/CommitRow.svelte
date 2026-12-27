<script lang="ts">
  import { UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';
  import { tooltip } from '../../lib/actions/tooltip';
  import type { GraphClicks } from '../../lib/graph-clicks';
  import { hiddenCommits } from '../../lib/graph-fold';
  import type { rowStateClasses } from '../../lib/graph-row-state';
  import { ROW_HEIGHT, X_SCALE } from '../../lib/graph-viewport';
  import { t } from '../../lib/i18n/index.svelte';
  import { parseInlineMarkdown } from '../../lib/inline-markdown';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { BranchInfo, Commit } from '../../lib/types';
  import type { BranchDrag } from '../../lib/utils/branch-drag.svelte';
  import type { GraphFocus } from '../../lib/utils/graph-focus.svelte';
  import InlineMarkdown from '../common/InlineMarkdown.svelte';
  import LinkifiedText from '../common/LinkifiedText.svelte';
  import CommitMetaCells from './CommitMetaCells.svelte';
  import CommitRefBadges from './CommitRefBadges.svelte';

  // One commit in the graph: its ref badges, subject and author / hash / date.

  interface Props {
    commit: Commit;
    index: number;
    classes: ReturnType<typeof rowStateClasses>;
    nodeColor: string;
    /** Where the message starts, right of the graph's lanes. */
    leftMargin: number;
    /** On the current branch but not on its upstream, or the other way round. */
    unpushed: boolean;
    unpulled: boolean;
    localBranches: ReadonlyMap<string, BranchInfo>;
    remoteFilter: string[];
    /** Whether Tab stops at this row. */
    tabStop: boolean;
    /** The author / hash / date cells are in the pinned overlay, not here. */
    horizontalScroll: boolean;
    metaWidth: number;
    /** The width of the pipeline status column; 0 while there is none. */
    statusWidth: number;
    clicks: GraphClicks;
    focus: GraphFocus;
    drag: BranchDrag;
    onContextMenu: (e: MouseEvent, commit: Commit) => void;
  }

  let {
    commit, index, classes, nodeColor, leftMargin, unpushed, unpulled, localBranches, remoteFilter,
    tabStop, horizontalScroll, metaWidth, statusWidth, clicks, focus, drag, onContextMenu,
  }: Props = $props();

  const hidden = $derived(hiddenCommits(commit.hash));
</script>

<div
  class={['commit-row', classes]}
  data-hash={commit.hash}
  style="height: {ROW_HEIGHT}px;"
  onclick={(e) => clicks.row(commit, e)}
  ondblclick={() => clicks.rowDouble(commit)}
  oncontextmenu={(e) => onContextMenu(e, commit)}
  use:tooltip={commit.hash === UNCOMMITTED_HASH ? t('graph.clickToOpenScm') : ''}
  role="row"
  aria-rowindex={index + 1}
  aria-selected={classes.selected}
  aria-owns={horizontalScroll ? `meta-${commit.hash}` : undefined}
  tabindex={tabStop ? 0 : -1}
  onfocus={() => focus.rowFocused(commit.hash)}
  onblur={() => focus.rowBlurred(commit.hash)}
  onkeydown={(e) => clicks.rowKey(e, commit)}
>
  <div class="col-message" role="gridcell" style="padding-left: {leftMargin * X_SCALE + 4}px;">
    {#if unpushed}
      <span class="local-dot" use:tooltip={t('graph.notPushed')}></span>
    {:else if unpulled}
      <span class="remote-dot" use:tooltip={t('graph.remoteOnly')}></span>
    {/if}
    <CommitRefBadges {commit} {nodeColor} {localBranches} {remoteFilter} {tabStop} {clicks} {focus} {drag} />
    {#if commit.hash === UNCOMMITTED_HASH}
      {@const label = t('graph.uncommitted', { staged: commit.uncommitted?.staged ?? 0, unstaged: commit.uncommitted?.unstaged ?? 0 })}
      <span class="commit-subject truncate" use:tooltip={t('graph.clickToOpenScm')}>{label}</span>
    {:else}
      <span class="commit-subject truncate" use:tooltip={commit.subject}>{#if uiStore.renderMarkdownInGraph}<InlineMarkdown nodes={parseInlineMarkdown(commit.subject)} />{:else}<LinkifiedText text={commit.subject} />{/if}</span>
      {#if hidden.count > 0}
        <span class="fold-count" aria-label={hidden.label} use:tooltip={hidden.label}>+{hidden.count}</span>
      {/if}
    {/if}
  </div>
  {#if horizontalScroll}
    <!-- Space is reserved here; the visible meta is the pinned overlay below. -->
    <div class="col-meta-spacer" style="width: {metaWidth}px;"></div>
  {:else}
    <div class="col-meta"><CommitMetaCells {commit} {statusWidth} {tabStop} /></div>
  {/if}
</div>

<style>
  /* Sits after the subject in .col-message (a flex row with a 5px gap): the
     subject shrinks with an ellipsis, the badge never does, so long messages
     can't cover it. */
  .fold-count {
    flex-shrink: 0;
    padding: 0 5px;
    border-radius: 8px;
    font-size: 0.85em;
    opacity: 0.8;
    background: var(--vscode-badge-background, #4d4d4d);
    color: var(--vscode-badge-foreground, #fff);
  }

  /* ---- Commit row ---- */
  .commit-row {
    /* Holds the tint of .row-flash (motion.css). */
    position: relative;
    display: flex;
    align-items: center;
    font-size: inherit;
    cursor: pointer;
    transition: background var(--motion-hover);
    user-select: none;
  }

  /* Driven by hoveredHash (not :hover) so the row and the pinned meta overlay
     highlight in the same reactive tick instead of a frame apart. */
  .commit-row.hovered {
    background: var(--bg-hover);
  }

  .commit-row.compare-base {
    background: rgba(99, 176, 244, 0.12);
    box-shadow: inset 3px 0 0 #63b0f4;
  }

  .commit-row.compare-active {
    background: rgba(99, 176, 244, 0.10);
    box-shadow: inset 3px 0 0 #63b0f4;
  }

  .commit-row.compare-mode:hover {
    background: rgba(99, 176, 244, 0.08);
  }

  .commit-row.selected {
    background: var(--bg-selected);
    color: var(--text-selected);
  }

  /* Right-click (context menu) highlight. In normal mode this full outline encloses
     the whole row; in scroll mode the pinned overlay draws the right side (see
     .meta-row.highlighted) while this covers the message side. */
  .commit-row.highlighted:not(.selected) {
    background: var(--bg-hover);
    outline: 1px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: -1px;
  }

  /* The commit a parent link jumped from keeps the right-click outline, so
     the way back stays visible. */
  .commit-row.jump-origin {
    outline: 1px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: -1px;
  }

  /* The browser ring is replaced by .focus-ring, set only for keyboard focus
     (see GraphFocus); a mouse click shows just the selection background. */
  .commit-row:focus-visible { outline: none; }

  .commit-row.focus-ring {
    outline: 1px solid var(--vscode-list-focusOutline, var(--vscode-focusBorder, #007fd4));
    outline-offset: -1px;
  }

  .commit-row.other-branch .commit-subject {
    opacity: 0.6;
  }

  .commit-row.search-dim {
    opacity: 0.3;
  }

  /* Reflog-only commits (#64): nothing but the reflog reaches them. Italic +
     faded so they read as "history that no longer exists on any ref". */
  .commit-row.unreachable .commit-subject {
    opacity: 0.45;
    font-style: italic;
  }

  .commit-row.search-current {
    background: color-mix(in srgb, var(--vscode-focusBorder, #007fd4) 20%, transparent);
    box-shadow: inset 3px 0 0 var(--vscode-focusBorder, #007fd4);
  }

  /* In normal mode the meta wrapper is transparent to layout, so author/hash/date
     behave exactly as direct flex children of the row. */
  .col-meta {
    display: contents;
  }

  /* Reserve the meta width inside each scrolling row. The visible meta is painted
     by the pinned overlay, which is layered separately above the graph. */
  .col-meta-spacer {
    flex-shrink: 0;
  }

  .local-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--status-info);
  }

  .remote-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--text-secondary, #888);
  }

  .commit-subject {
    flex: 1;
    min-width: 0;
  }

  .commit-row.bisect-bad,
  .commit-row.bisect-start-bad {
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
    box-shadow: inset 3px 0 0 var(--status-danger);
  }

  .commit-row.bisect-start-good {
    background: color-mix(in srgb, var(--status-success) 12%, transparent);
    box-shadow: inset 3px 0 0 var(--status-success);
  }

  .commit-row.bisect-culprit {
    background: color-mix(in srgb, var(--status-attention) 15%, transparent);
    box-shadow: inset 3px 0 0 var(--status-attention);
  }

  .commit-row.bisect-mode:hover {
    background: rgba(99, 176, 244, 0.08);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .commit-row.compare-base,
  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .commit-row.compare-active {
    background: rgba(40, 100, 180, 0.08);
    box-shadow: inset 3px 0 0 #1a5fa0;
  }
</style>
