<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { dotAt } from '../../../../src/git/graph-dots';
  import { isUncommittedRow, UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';
  import { GRAPH_COLUMN_WIDTH } from '../../../../src/utils/ui-prefs';
  import { branchDropMenu, commitContextMenu } from '../../lib/commit-context-menu';
  import { headBranch } from '../../lib/dot-turns';
  import { GraphClicks } from '../../lib/graph-clicks';
  import { mergeFoldState, type Fold } from '../../lib/graph-fold';
  import { buildUncommittedMenu, buildWorktreeRowMenu } from '../../lib/graph-menus';
  import { rowStateClasses, type RowStateContext } from '../../lib/graph-row-state';
  import { columnPads, graphColumns, graphLinesWidth, rowHeight, type GraphColumns } from '../../lib/graph-viewport';
  import { t } from '../../lib/i18n/index.svelte';
  import { badgeCard } from '../../lib/stores/badge-card.svelte';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { graphColorsStore } from '../../lib/stores/graph-colors.svelte';
  import { graphViewStore } from '../../lib/stores/graph-view';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import { createShownRows } from '../../lib/utils/shown-rows';
  import { rowFlashStore } from '../../lib/stores/row-effects.svelte';
  import { scaled } from '../../lib/ui-scale.svelte';
  import { signatureStore } from '../../lib/stores/signatures.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import type { Commit } from '../../lib/types';
  import { graphLoadDistance, isNearBottom, nextFill, nextWindow } from '../../lib/utils/auto-load';
  import { BisectPick } from '../../lib/utils/bisect-pick.svelte';
  import { BranchDrag } from '../../lib/utils/branch-drag.svelte';
  import { createBranchSetsCache } from '../../lib/utils/branch-sets';
  import { resolveGraphColor } from '../../lib/utils/graph-color';
  import { GraphMorph } from '../../lib/utils/graph-morph';
  import { GraphFocus } from '../../lib/utils/graph-focus.svelte';
  import { GraphDrawing } from '../../lib/utils/graph-drawing.svelte';
  import { GraphKeyboard } from '../../lib/utils/graph-keyboard.svelte';
  import { followGraphJumps } from '../../lib/utils/graph-jumps.svelte';
  import { loadSelectedComparison } from '../../lib/utils/compare-loader.svelte';
  import { resumeRebaseAfterCheckout } from '../../lib/rebase-resume';
  import { GraphScroll } from '../../lib/utils/graph-scroll.svelte';
  import { GraphColumnSizes, type MetaColumn } from '../../lib/utils/graph-column-widths.svelte';
  import { measureColumnWidth } from '../../lib/utils/measure-column';
  import { hashWidthSamples } from '../../lib/utils/hash-abbrev.svelte';
  import { afterTick } from '../../lib/utils/surface';
  import ColumnResizeHandle from '../common/ColumnResizeHandle.svelte';
  import ContextMenu, { type MenuItem } from '../common/ContextMenu.svelte';
  import LoadMoreButton from '../common/LoadMoreButton.svelte';
  import PipelineHoverCard from '../pipelines/PipelineHoverCard.svelte';
  import BisectIndicator from './BisectIndicator.svelte';
  import ChangesHoverCard from './ChangesHoverCard.svelte';
  import CommitRow from './CommitRow.svelte';
  import FoldButtons from './FoldButtons.svelte';
  import FoldedBadgesCard from './FoldedBadgesCard.svelte';
  import GraphLines from './GraphLines.svelte';
  import PinnedMeta from './PinnedMeta.svelte';
  import PinnedRow from './PinnedRow.svelte';

  interface Props {
    searchMatchedHashes?: Set<string> | null;
    searchNavigateHash?: string | null;
    /** Scroll a row into view without the search highlight (Show in Graph). */
    revealRequest?: { hash: string; nonce: number } | null;
    bisectActive?: boolean;
    bisectCulpritHash?: string | null;
    remoteFilter?: string[];
    /** Ask for the log up to `limit` commits under the graph's current filters (#136). */
    onLoadMore: (limit: number) => void;
    headJumpNonce?: number;
    onHeadOffscreenChange?: (offscreen: boolean) => void;
  }

  let { searchMatchedHashes = null, searchNavigateHash = null, revealRequest = null, bisectActive = false, bisectCulpritHash = null, remoteFilter = [], onLoadMore, headJumpNonce = 0, onHeadOffscreenChange = () => {} }: Props = $props();

  let contextMenu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);
  // The right-clicked commit, outlined while its menu or a modal opened from
  // it is showing.
  let contextMenuHash = $state<string | null>(null);
  $effect(() => {
    if (!modalStore.anyOpen) { contextMenuHash = null; }
  });

  // Walk the graph as drawn: across commits hidden by Simplify/folds (#95).
  const cachedBranchSets = createBranchSetsCache();
  const branchSets = $derived(cachedBranchSets(
    commitStore.graphCommits, branchStore.currentBranch, commitStore.headHash, commitStore.hiddenHashes.size, commitStore.rows,
  ));

  const bisect = new BisectPick();
  $effect(() => {
    if (!bisectActive) bisect.clear();
  });

  let isSearchActive = $derived(searchMatchedHashes !== null);
  // Another filter's log is on its way: the graph stays, dimmed, until then.
  // Not when the user comes back to it from another view.
  const firstShown = commitStore.commits.length === 0;
  const reloading = $derived(commitStore.loading && commitStore.commits.length > 0);

  let displayCommits = $derived(commitStore.commits);
  let displayDots = $derived(commitStore.dots);
  let displayLeftMargin = $derived(commitStore.commitLeftMargin);

  /** The Uncommitted changes row stays in view while the commits scroll. */
  const pinnedCommit = $derived(displayCommits[0]?.hash === UNCOMMITTED_HASH ? displayCommits[0] : null);

  const scroll = new GraphScroll({
    rowCount: () => displayCommits.length,
    hashAt: row => displayCommits[row]?.hash,
    position: hash => commitStore.rows.get(hash),
    columns: () => columns,
    leftMargin: () => displayLeftMargin,
    pinnedRows: () => (pinnedCommit ? 1 : 0),
    following: () => uiPrefs.followMessages,
    onLeave: () => uiPrefs.set({ followMessages: false }),
    onFrame: () => {
      maybeAutoLoadMore();
      // Mid-drag wheel scroll: re-resolve the target once the rows re-render.
      if (branchDrag.source) afterTick(branchDrag.updateTarget);
    },
  });
  const focus = new GraphFocus(() => scroll.container);
  $effect(() => focus.listen());
  const keyboard = new GraphKeyboard({
    scroll, focus, bisect, foldOf,
    bisectFound: () => !!bisectCulpritHash,
    menuOpen: () => contextMenu !== null,
  });
  // Rows added or taken away above the view (new commits, a fold) don't move it.
  const morph = new GraphMorph(scroll);
  // The badges follow the source filter together with the rows, not before.
  let lastFilter: string[] | undefined;
  const shownFilter = $derived.by(() => {
    if (!reloading || !lastFilter) lastFilter = remoteFilter;
    return lastFilter;
  });
  let morphing = false;
  let rowsBefore = untrack(() => displayCommits);
  $effect.pre(() => {
    void displayCommits;
    untrack(() => {
      scroll.notePlace();
      // One that changes nothing leaves a move that is under way alone.
      morphing = graphViewStore.morph;
      graphViewStore.morph = false;
      graphViewStore.moving = morphing;
      if (morphing) morph.capture();
    });
  });
  $effect(() => {
    const rows = displayCommits;
    graphViewStore.moving = false;
    if (rows === rowsBefore) return;
    const before = rowsBefore;
    untrack(() => scroll.keepPlace(before));
    const place = scroll.container?.scrollTop ?? 0;
    rowsBefore = rows;
    // Once the rows of the new scroll position are drawn, still before a paint.
    if (morphing) afterTick(() => morph.start(before.map(c => c.hash), rows.map(c => c.hash), place, headBranch(before) === headBranch(rows)));
  });
  // Before the jumps: one asked for while the graph was away starts from there.
  // Sized first, so that the size arriving later doesn't scroll it elsewhere.
  $effect(() => {
    // Also when the font size of the editor changed the height of the rows.
    void rowHeight();
    if (scroll.container) untrack(() => { scroll.handleResize(); scroll.restore(); });
  });
  followGraphJumps({
    scroll, keyboard,
    position: hash => commitStore.rows.get(hash),
    searchHash: () => searchNavigateHash,
    reveal: () => revealRequest,
    headJumpNonce: () => headJumpNonce,
    onHeadOffscreenChange: offscreen => onHeadOffscreenChange(offscreen),
  });
  const clicks = new GraphClicks({ bisect, select: selectCommit });
  // Drop one branch label on another to rebase/merge (see BranchDrag).
  const branchDrag = new BranchDrag({
    scrollContainer: () => scroll.container,
    onOver: el => badgeCard.dragOver(el),
    onDrop: (source, target, x, y) => {
      const items = branchDropMenu(source, target, new Set(branchStore.localByName.keys()));
      if (items) contextMenu = { x, y, items };
    },
  });

  // Hovered row hash, so the row and its pinned meta overlay highlight as one row.
  let hoveredHash = $state<string | null>(null);
  // The date column fits the widest date the current format/locale can produce
  // (relative times are much narrower than a full date).
  const dateCol = $derived({ min: scaled(60), max: scaled(300), fallback: scaled(150) });
  let dateMeasureEl: HTMLDivElement | undefined = $state();
  const fittingDate = $derived(measureColumnWidth(dateMeasureEl, [t('graph.date'), ...dateFormatStore.widthSamples()], dateCol));
  // Large repos abbreviate hashes to 10-12 characters.
  let hashMeasureEl: HTMLDivElement | undefined = $state();
  const fittingHash = $derived(measureColumnWidth(
    hashMeasureEl,
    [t('graph.sha'), ...hashWidthSamples(commitStore.commits.map(c => c.abbreviatedHash))],
    { min: scaled(50), max: scaled(200), fallback: scaled(75) },
  ));

  // The pipeline icons end the message column, and get one of their own among
  // the pinned ones when the graph scrolls sideways. It is there before they
  // are, and without any: the messages would be cut anew when they come in.
  const statusWidth = $derived(uiStore.showPipelineStatus ? scaled(20) : 0);

  const pads = $derived(columnPads(statusWidth > 0));

  // Room for a usual first and last name, and no more, so that short names are
  // near what follows; a long one is cut off, at the same length with and without
  // the signature icons. Without them, the space after it is about as wide as the
  // one before a date.
  const hasSignatures = $derived(uiStore.showSignatureStatus && signatureStore.signed);
  const authorEnd = $derived(scaled(hasSignatures ? 4 : 14));
  const fittingAuthor = $derived(pads.author + scaled(hasSignatures ? 121 : 100) + authorEnd);

  const linesWidth = $derived(graphLinesWidth(displayLeftMargin));
  const sizes = new GraphColumnSizes({
    fitting: () => ({ author: fittingAuthor, hash: fittingHash, date: fittingDate }),
    viewWidth: () => scroll.width - statusWidth,
    linesWidth: () => linesWidth,
  });

  // Right-side columns (author + sha + date) and the minimum width we always
  // reserve for the commit message.
  let metaWidth = $derived(statusWidth + sizes.total);

  // A reload or repo switch replaces the commit set; drop the jump path so it can't
  // reference commits that are no longer present. Keyed on the commits
  // themselves, not the array: saving a file replaces only a row of
  // uncommitted changes (a new array), which must not end the jump exploration.
  const commitSetKey = $derived.by(() => {
    const list = commitStore.commits.filter(c => !isUncommittedRow(c.hash));
    return `${uiStore.activeRepo}\0${list.length}\0${list[0]?.hash ?? ''}\0${list.at(-1)?.hash ?? ''}`;
  });
  $effect(() => {
    void commitSetKey;
    keyboard.endJumps();
  });

  // Clearing the selection (e.g. Esc deselects the commit and closes the bottom
  // panel) ends the current jump exploration, so drop the path too. The
  // keyboard focus ring goes with it: with nothing selected ↑/↓ restart from
  // the top, so a ring left on the old row would mark a position navigation no
  // longer continues from. This also matches a mouse-selected row, which never
  // shows the ring.
  $effect(() => {
    if (uiStore.selectedCommitHash === null) {
      keyboard.endJumps();
      focus.ring = null;
    }
  });

  let totalHeight = $derived(displayCommits.length * rowHeight());

  // In huge repos (e.g. nixpkgs) hundreds of concurrent branches make the
  // graph wider than the viewport: rows then scroll sideways (see graphColumns).
  let columns: GraphColumns = $derived(graphColumns(displayLeftMargin, scroll.width, metaWidth));
  let horizontalScroll = $derived(columns.horizontalScroll);
  $effect(() => { uiStore.graphIsWide = horizontalScroll; });
  // Also as the graph gets wide again: where it was before that says nothing now.
  $effect(() => {
    if (horizontalScroll && uiPrefs.followMessages) untrack(() => scroll.follow());
  });
  let contentWidth = $derived(columns.contentWidth);

  const range = $derived(scroll.range);
  const shownRows = createShownRows<Commit>();
  const visibleCommits = $derived(shownRows(displayCommits, range));

  // In a view narrower than the columns the rows stick out of it, and what stays at
  // the top has to cover them there too. The rest is the padding of the message's column.
  const columnsWidth = $derived(`calc(${columns.graphWidth + metaWidth}px + 1rem + ${pads.message}px)`);

  const scrollingCommits = $derived(pinnedCommit && range.start === 0 ? visibleCommits.slice(1) : visibleCommits);
  const isRendered = (hash: string) => hash === pinnedCommit?.hash || visibleCommits.some(v => v.commit.hash === hash);

  // ---- Keyboard focus ----
  // One tab stop for the whole list (roving tabindex): the selected row when it
  // is rendered, else the first rendered row. Tab enters/leaves the graph in one
  // step instead of walking every row; ↑/↓ move within it. Only that row's ref
  // badges follow it in the tab order, not every rendered row's.
  let tabStopHash = $derived.by(() => {
    const sel = uiStore.selectedCommitHash;
    if (sel && isRendered(sel)) return sel;
    return visibleCommits[0]?.commit.hash ?? null;
  });

  // A focused row scrolled out of the rendered window is destroyed without a
  // blur; drop its ring so it doesn't reappear on an unfocused row later.
  $effect(() => {
    if (focus.ring && !isRendered(focus.ring)) focus.ring = null;
  });

  const drawing = new GraphDrawing(() => range);

  function foldOf(hash: string): Fold | undefined {
    const i = commitStore.rows.get(hash);
    return i !== undefined ? dotAt(displayDots, i)?.fold : undefined;
  }

  // Same action as the "Load more commits" button, shared so auto-load sends an
  // identical request. The guards make it a no-op when there is nothing to load
  // or a request is already in flight; `loadingMore` is cleared by `setData`
  // when the response arrives, so it doubles as the in-flight flag.
  function loadMore(limit = nextWindow(commitStore.currentLimit)) {
    if (!commitStore.hasMore || commitStore.loadingMore) return;
    commitStore.setLoadingMore(true);
    onLoadMore(limit);
  }

  // Issue #61: unless gitGraphPlus.autoLoadHistory is off, fetch the next chunk
  // as soon as the user scrolls near the bottom. The check is O(1) per scroll
  // event, and with the setting off only the button loads more. Skipped
  // for search results (a fixed, non-paginated set), while the graph is still
  // loading its first page, and after a failure, when only the button tries again.
  function maybeAutoLoadMore() {
    const { container } = scroll;
    if (!container || !uiStore.autoLoadHistory) return;
    if (!commitStore.hasMore || commitStore.loadingMore || commitStore.loading || commitStore.loadFailed) return;
    if (isSearchActive) return;
    if (isNearBottom(container.scrollTop, container.clientHeight, container.scrollHeight, graphLoadDistance(container.clientHeight, container.scrollHeight))) loadMore();
  }

  // Folded rows (Simplify, collapsed merges) can leave nothing to scroll, so no
  // scroll asks for more. A new log is filled before it is shown (GraphFill),
  // which goes by this height; what is shown already, as the height changes.
  // Not as a request ends, or one that fails would be sent again and again.
  const heightToFill = $derived(scroll.container && uiStore.autoLoadHistory && !isSearchActive ? scroll.height : 0);
  $effect(() => {
    graphViewStore.heightToFill = heightToFill;
    return () => { graphViewStore.heightToFill = 0; };
  });
  $effect(() => {
    void displayCommits;
    const height = heightToFill;
    untrack(() => {
      if (commitStore.loading || commitStore.loadFailed) return;
      const next = nextFill(totalHeight, height, commitStore.currentLimit, scroll.container?.scrollTop);
      if (next !== null) loadMore(next);
    });
  });

  // Derive the hovered row from the pointer's Y position over the whole scroll
  // surface. One coordinate-based handler covers the rows and the pinned meta
  // overlay alike, so they always resolve to the same row with no cross-element
  // enter/leave flicker.
  function handleRowHover(e: PointerEvent) {
    if (pinnedCommit && (e.target as Element).closest('.pinned-row')) { hoveredHash = pinnedCommit.hash; return; }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const idx = Math.floor((e.clientY - rect.top) / rowHeight());
    hoveredHash = idx >= 0 && idx < displayCommits.length ? displayCommits[idx].hash : null;
  }

  // Its own derived, so a hover (which rebuilds rowState) doesn't rebuild it.
  const selectedSet = $derived(new Set(uiStore.selectedCommitHashes));
  const rowState = $derived<RowStateContext>({
    hoveredHash,
    contextMenuHash,
    focusRingHash: focus.ring,
    jumpOrigin: uiStore.jumpOrigin,
    selectedCommitHash: uiStore.selectedCommitHash,
    selectedSet,
    multiSelectArmed: uiStore.multiSelectArmed,
    comparing: uiStore.comparing,
    compareRef1: uiStore.compareRef1,
    compareRef2: uiStore.compareRef2,
    searchMatchedHashes,
    searchNavigateHash,
    currentBranchCommits: branchSets.currentBranchCommits,
    bisectActive,
    bisectBadCommit: bisect.bad,
    bisectStartBad: bisect.startBad,
    bisectStartGood: bisect.startGood,
    bisectCulpritHash,
    flashing: rowFlashStore.hashes,
  });

  function selectCommit(hash: string) {
    keyboard.endJumps();
    uiStore.selectSingle(hash);
  }

  function openContextMenu(e: MouseEvent, commit: Commit) {
    e.preventDefault();
    let items: MenuItem[];
    if (commit.hash === UNCOMMITTED_HASH) {
      items = buildUncommittedMenu(() => { contextMenu = null; });
    } else if (commit.uncommitted?.worktree) {
      contextMenuHash = commit.hash;
      items = buildWorktreeRowMenu(commit.uncommitted.worktree);
    } else {
      contextMenuHash = commit.hash;
      items = commitContextMenu(commit, {
        branchSets, selectedSet, bisect,
        fold: foldOf(commit.hash),
        mergeFoldState: mergeFoldState(displayDots),
        dropOutline: () => { contextMenuHash = null; },
      });
    }
    contextMenu = { x: e.clientX, y: e.clientY, items };
  }

  onMount(() => {
    const stopListening = resumeRebaseAfterCheckout(() => { contextMenuHash = null; });
    return () => {
      stopListening();
      scroll.dispose();
      morph.end();
      branchDrag.end();
    };
  });

  // Keep the viewport size in sync with the actual container. Its height changes
  // when the bottom panel opens/closes or is resized, which fires no window
  // resize — without this, scroll-into-view would compute against a stale height
  // and could leave the selected row hidden behind the bottom panel.
  $effect(() => {
    if (!scroll.container) return;
    const el = scroll.container;
    untrack(scroll.handleResize);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(scroll.handleResize);
    ro.observe(el);
    return () => ro.disconnect();
  });

  loadSelectedComparison();
</script>

<svelte:window onresize={scroll.handleResize} onkeydown={keyboard.onkeydown} />

<div class="commit-graph" class:h-scroll={horizontalScroll} class:reloading aria-busy={reloading} bind:this={scroll.container} onscroll={scroll.handleScroll} style="--author-col-width: {sizes.shown.author}px; --author-end: {authorEnd}px; --hash-col-width: {sizes.shown.hash}px; --date-col-width: {sizes.shown.date}px; --message-pad: {pads.message}px; --author-pad: {pads.author}px;">
  <div class="col-hash width-measure" aria-hidden="true" bind:this={hashMeasureEl}></div>
  <div class="col-date width-measure" aria-hidden="true" bind:this={dateMeasureEl}></div>
  {#if reloading}
    <div class="reload-spinner motion-late"><span class="spinner" role="status" aria-label={t('common.loadingCommits')}></span></div>
  {/if}
  {#if commitStore.loading && !isSearchActive && !reloading}
    <div class="empty-state motion-wait"><span class="spinner"></span> {t('common.loadingCommits')}</div>
  {:else if commitStore.notGitRepo}
    <div class="empty-state">{t('graph.notGitRepo')}</div>
  {:else if displayCommits.length === 0}
    <div class="empty-state">{isSearchActive ? t('graph.noResults') : t('graph.noCommits')}</div>
  {:else}
    {#snippet resizer(column: MetaColumn, name: string)}
      <span class="col-resizer">
        <ColumnResizeHandle
          bind:width={() => sizes.width(column), width => sizes.set(column, width)}
          min={GRAPH_COLUMN_WIDTH.min}
          max={sizes.max(column)}
          column="right"
          label={t('graph.resizeColumn', { name })}
          onEnd={() => sizes.save()}
          onReset={() => sizes.reset(column)}
        />
      </span>
    {/snippet}
    <!-- Column headers -->
    <div class="graph-header list-header" class:motion-open={firstShown} bind:this={scroll.header} style="min-width: {columnsWidth};{contentWidth ? ` width: ${contentWidth}px;` : ''}">
      <div class="col-message">{t('graph.description')}</div>
      <div class="col-meta">
        {#if statusWidth > 0}<div style="width: {statusWidth}px;"></div>{/if}
        <div class="col-author">{@render resizer('author', t('graph.author'))}{t('graph.author')}</div>
        <div class="col-hash">{@render resizer('hash', t('graph.sha'))}{t('graph.sha')}</div>
        <div class="col-date">{@render resizer('date', t('graph.date'))}{t('graph.date')}</div>
      </div>
    </div>

    <!-- Virtual scroll container -->
    <div
      class="scroll-content motion-dim"
      class:motion-open={firstShown}
      style="height: {totalHeight}px; position: relative;{contentWidth ? ` width: ${contentWidth}px;` : ''}"
      role="presentation"
      onpointermove={handleRowHover}
      onpointerleave={() => { hoveredHash = null; }}
    >
      <GraphLines
        paths={drawing.paths}
        links={drawing.links}
        dots={drawing.dots}
        width={columns.graphWidth}
        height={totalHeight}
        rowHeight={rowHeight()}
      />

      <FoldButtons dots={drawing.dots} commits={visibleCommits} width={columns.graphWidth} height={totalHeight} onContextMenu={openContextMenu} />

      {#snippet commitRow(commit: Commit, index: number, sideways: boolean)}
        {@const dot = dotAt(displayDots, index)}
        {@const nodeColor = dot ? resolveGraphColor(graphColorsStore.palette, dot.color, dot.colorOverride) : '#888'}
        <CommitRow
          {commit}
          {index}
          classes={rowStateClasses(commit, rowState)}
          {nodeColor}
          leftMargin={displayLeftMargin[index] ?? 0}
          unpushed={branchSets.currentBranchLocalOnly.has(commit.hash)}
          unpulled={branchSets.currentBranchRemoteAhead.has(commit.hash)}
          localBranches={branchStore.localByName}
          remoteFilter={shownFilter}
          tabStop={tabStopHash === commit.hash}
          horizontalScroll={sideways}
          {metaWidth}
          messageWidth={(contentWidth || scroll.width) - metaWidth}
          {statusWidth}
          {clicks}
          {focus}
          drag={branchDrag}
          onContextMenu={openContextMenu}
        />
      {/snippet}

      <!-- Commit rows -->
      <div
        class="rows"
        role="grid"
        aria-label={t('toolbar.history')}
        aria-rowcount={displayCommits.length}
        aria-multiselectable="true"
      >
        {#if pinnedCommit}
          <PinnedRow
            dot={dotAt(displayDots, 0)}
            graphWidth={columns.graphWidth}
            stuck={scroll.top > 0}
            viewWidth={horizontalScroll ? scroll.width : 0}
            minWidth={horizontalScroll ? '0' : columnsWidth}
          >
            {@render commitRow(pinnedCommit, 0, false)}
          </PinnedRow>
        {/if}
        <div class="visible-rows" role="presentation" style="position: absolute; top: {(scrollingCommits[0]?.index ?? 0) * rowHeight()}px; width: 100%;">
          {#each scrollingCommits as { commit, index } (commit.hash)}
            {@render commitRow(commit, index, horizontalScroll)}
          {/each}
        </div>
      </div>

      {#if horizontalScroll}
        <PinnedMeta commits={scrollingCommits} {rowState} width={metaWidth} height={totalHeight} {statusWidth} {tabStopHash} {clicks} onContextMenu={openContextMenu} />
      {/if}

    </div>

    {#if commitStore.hasMore && !isSearchActive}
      <LoadMoreButton label={t('graph.loadMore')} loading={commitStore.loadingMore} onclick={() => loadMore()} />
    {/if}
  {/if}
</div>

<PipelineHoverCard />
<ChangesHoverCard />
<FoldedBadgesCard {clicks} {focus} drag={branchDrag} onContextMenu={openContextMenu} />

{#if bisect.bad}
  <BisectIndicator bad={bisect.bad} onCancel={() => { bisect.bad = null; }} />
{/if}

{#if contextMenu}
  <ContextMenu
    x={contextMenu.x}
    y={contextMenu.y}
    items={contextMenu.items}
    onClose={() => { contextMenu = null; if (!modalStore.anyOpen) contextMenuHash = null; }}
  />
{/if}

<style>
  /* ---- Layout ---- */
  .commit-graph {
    /* Commits that aren't on the current branch. */
    --other-branch-opacity: 0.5;
    height: 100%;
    overflow-y: auto;
    overflow-x: auto;
    position: relative;
    /* keepPlace does this, for rows the browser can't match up. */
    overflow-anchor: none;
  }

  /* A quick reload is over before either shows, so nothing flickers. */
  .reloading .scroll-content {
    opacity: 0.45;
    transition-delay: 0.15s;
  }

  /* Takes no room, and stays in the middle of the view while it scrolls. */
  .reload-spinner {
    position: sticky;
    top: 50%;
    left: 0;
    height: 0;
    z-index: 11;
    text-align: center;
    pointer-events: none;
  }

  /* The old graph during a change of view (graph-morph.ts), clipped to the view. */
  .commit-graph :global(.graph-ghost) {
    position: absolute;
    z-index: 9;
    overflow: hidden;
    pointer-events: none;
  }

  /* The lines of both, where those of the graph are (GraphLines). */
  .commit-graph :global(.graph-ghost-lines) {
    position: absolute;
    inset: 0;
    z-index: 3;
    isolation: isolate;
    pointer-events: none;
  }

  /* ---- Header ---- */
  .graph-header > div {
    padding: 0 1rem;
  }

  /* No z-index: the pinned row goes over the lines, the other rows beneath. */
  .rows {
    position: absolute;
    inset: 0;
  }

  .visible-rows {
    z-index: 1;
  }

  /* ---- Columns ---- */
  .commit-graph :global(.col-message) {
    /* The whole row's height, so that a badge's focus ring is not cut. */
    align-self: stretch;
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0 var(--message-pad) 0 1rem;
    overflow: hidden;
  }

  /* In normal mode the meta wrapper is transparent to layout, so author/hash/date
     behave exactly as direct flex children of the row. */
  .col-meta {
    display: contents;
  }

  /* The graph header's meta columns stay pinned to the right while the header
     scrolls horizontally. (The body rows use the overlay below instead.) */
  .commit-graph.h-scroll .col-meta {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    position: sticky;
    right: 0;
    z-index: 5;
    background-color: var(--bg-primary);
    /* Cancel the `.graph-header > div` padding so the header labels line up exactly
       with the overlay content below (whose cells carry their own padding). */
    padding: 0;
  }

  /* Isolate so the graph SVG and the pinned meta overlay resolve their z-index in
     one local context, regardless of any ancestor stacking contexts. */
  .commit-graph.h-scroll .scroll-content {
    isolation: isolate;
  }

  /* In horizontal-scroll mode the load-more row would otherwise sit at the
     content's left origin and slide out of view as the user scrolls right to
     follow a wide graph. Pin it to the left of the viewport (width stays the
     visible width, so the centered button is always reachable without
     horizontally scrolling back). */
  .commit-graph.h-scroll :global(.load-more-row) {
    position: sticky;
    left: 0;
    width: 100%;
  }

  .commit-graph :global(.col-author) {
    width: var(--author-col-width);
    flex-shrink: 0;
    padding: 0 var(--author-end) 0 var(--author-pad);
    font-size: var(--text-sm);
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .commit-graph :global(.col-date) {
    width: var(--date-col-width, 150px);
    flex-shrink: 0;
    /* The longest date fills the column: this is what keeps it off the hash. */
    padding: 0 1rem 0 1.2rem;
    font-size: var(--text-sm);
    white-space: nowrap;
    /* Right-aligned so locale/relative dates of varying length line up. */
    text-align: right;
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .commit-graph :global(.col-hash) {
    width: var(--hash-col-width, 7.5rem);
    flex-shrink: 0;
    padding: 0 0.4rem;
    font-size: var(--text-sm);
    font-family: var(--vscode-editor-font-family, monospace);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .graph-header :is(.col-author, .col-hash, .col-date) {
    position: relative;
    align-self: stretch;
    display: flex;
    align-items: center;
    font: inherit;
  }

  .graph-header .col-date { justify-content: flex-end; }

  /* Over the space at the start of its column. */
  .col-resizer {
    position: absolute;
    inset: 0 auto 0 0;
    display: flex;
  }

  /* Off-screen twin of a cell, used only to measure the column width. */
  .commit-graph > .width-measure {
    position: absolute;
    top: 0;
    left: 0;
    width: auto;
    overflow: visible;
    visibility: hidden;
    pointer-events: none;
  }

  /* A font has more room below its letters than above, or the other way around:
     centered by their capitals instead, the texts of a row are level with its
     dot, badges and icons, as those in a badge are. The padding is for what
     hangs below the line, which would be cut; the bit more of it puts them on
     the line of the badges' smaller text, or rounding could part the two. */
  @supports (text-box: trim-both cap alphabetic) {
    .commit-graph :global(:is(.commit-row, .meta-row) :is(.truncate, .col-hash, .col-date, .count-pill)) {
      text-box: trim-both cap alphabetic;
      padding-block: 0.5em 0.54em;
    }

    /* Smaller than the message, and on its line, as the badges are. */
    .commit-graph :global(:is(.commit-row, .meta-row) :is(.col-author .truncate, .col-hash, .col-date)) { padding-bottom: 0.48em; }

    .commit-graph :global(.commit-row .count-pill) { padding-block: 0.4rem; }
  }
</style>
