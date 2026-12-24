<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';
  import { branchDropMenu, commitContextMenu, openInteractiveRebase } from '../../lib/commit-context-menu';
  import { compareRequest } from '../../lib/compare-selection';
  import { GraphClicks } from '../../lib/graph-clicks';
  import { mergeFoldState, setMergeCollapsed, type Fold } from '../../lib/graph-fold';
  import { buildUncommittedMenu } from '../../lib/graph-menus';
  import { computeJumpTarget, computeNavigationTarget, MAX_JUMP_PATH } from '../../lib/graph-navigation';
  import { buildPathD } from '../../lib/graph-path';
  import { rowStateClasses, type RowStateContext } from '../../lib/graph-row-state';
  import { buildPathChunks, graphColumns, linksSortedByStart, ROW_HEIGHT, visibleLinks as linksInView, visiblePathIndices, X_SCALE, type GraphColumns } from '../../lib/graph-viewport';
  import { t } from '../../lib/i18n/index.svelte';
  import { rebaseAfterCheckoutStep } from '../../lib/rebase-after-checkout';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { graphColorsStore } from '../../lib/stores/graph-colors.svelte';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { Commit } from '../../lib/types';
  import { isNearBottom } from '../../lib/utils/auto-load';
  import { BisectPick } from '../../lib/utils/bisect-pick.svelte';
  import { BranchDrag } from '../../lib/utils/branch-drag.svelte';
  import { createBranchSetsCache } from '../../lib/utils/branch-sets';
  import { resolveGraphColor } from '../../lib/utils/graph-color';
  import { GraphFocus } from '../../lib/utils/graph-focus.svelte';
  import { GraphScroll } from '../../lib/utils/graph-scroll.svelte';
  import { onHostMessage } from '../../lib/utils/host-request';
  import { measureColumnWidth } from '../../lib/utils/measure-column';
  import { afterTick, surfaceFailure } from '../../lib/utils/surface';
  import { isTypingInField } from '../../lib/utils/typing-target';
  import { getVsCodeApi, type ExtensionMessage } from '../../lib/vscode-api';
  import ContextMenu, { type MenuItem } from '../common/ContextMenu.svelte';
  import LoadMoreButton from '../common/LoadMoreButton.svelte';
  import BisectIndicator from './BisectIndicator.svelte';
  import CommitRow from './CommitRow.svelte';
  import FoldButtons from './FoldButtons.svelte';
  import GraphLines from './GraphLines.svelte';
  import PinnedMeta from './PinnedMeta.svelte';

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

  const vscode = getVsCodeApi();

  let contextMenu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);
  // The right-clicked commit, outlined while its menu or a modal opened from
  // it is showing.
  let contextMenuHash = $state<string | null>(null);
  $effect(() => {
    if (!modalStore.anyOpen) { contextMenuHash = null; }
  });

  // Maps for O(1) local branch lookup (replaces repeated branches.find())
  const localBranchMap = $derived(new Map(branchStore.branches.filter(b => !b.remote).map(b => [b.name, b])));

  // Walk the graph as drawn: across commits hidden by Simplify/folds (#95).
  const cachedBranchSets = createBranchSetsCache();
  const branchSets = $derived(cachedBranchSets(
    commitStore.graphCommits, branchStore.currentBranch, commitStore.headHash, commitStore.hiddenHashes.size,
  ));

  const bisect = new BisectPick();
  $effect(() => {
    if (!bisectActive) bisect.clear();
  });

  let isSearchActive = $derived(searchMatchedHashes !== null);

  let displayCommits = $derived(commitStore.commits);
  let displayPaths = $derived(commitStore.paths);
  let displayLinks = $derived(commitStore.links);
  let displayDots = $derived(commitStore.dots);
  let displayLeftMargin = $derived(commitStore.commitLeftMargin);
  const displayPositions = $derived(new Map(displayCommits.map((c, i) => [c.hash, i])));

  const scroll = new GraphScroll({
    rowCount: () => displayCommits.length,
    position: hash => displayPositions.get(hash),
    columns: () => columns,
    leftMargin: () => displayLeftMargin,
    onFrame: () => {
      maybeAutoLoadMore();
      // Mid-drag wheel scroll: re-resolve the target once the rows re-render.
      if (branchDrag.source) afterTick(branchDrag.updateTarget);
    },
  });
  const focus = new GraphFocus(() => scroll.container);
  $effect(() => focus.listen());
  const clicks = new GraphClicks({ bisect, select: selectCommit });
  // Drop one branch label on another to rebase/merge (see BranchDrag).
  const branchDrag = new BranchDrag({
    scrollContainer: () => scroll.container,
    onDrop: (source, target, x, y) => {
      const items = branchDropMenu(source, target, new Set(localBranchMap.keys()));
      if (items) contextMenu = { x, y, items };
    },
  });

  // Hovered row hash, so the row and its pinned meta overlay highlight as one row.
  let hoveredHash = $state<string | null>(null);
  // Trail of commits visited during the current run of Ctrl/Cmd jumps, so reversing
  // a jump returns to where we came from. Cleared by any non-jump navigation.
  let navPath: string[] = [];

  // The date column fits the widest date the current format/locale can produce
  // (relative times are much narrower than a full date).
  const DATE_COL = { min: 60, max: 300, fallback: 150 };
  let dateMeasureEl: HTMLDivElement | undefined = $state();
  let dateColWidth = $derived(measureColumnWidth(dateMeasureEl, [t('graph.date'), ...dateFormatStore.widthSamples()], DATE_COL));

  // Right-side columns (author + sha + date) and the minimum width we always
  // reserve for the commit message. Author/sha mirror the fixed CSS widths.
  let metaWidth = $derived(120 + 75 + dateColWidth);

  // Scroll to search result when navigating
  $effect(() => {
    if (searchNavigateHash && scroll.container) {
      navPath = [];
      scroll.scrollIntoView(searchNavigateHash, 'center');
    }
  });

  // Scroll to a revealed commit (Show in Graph / sidebar stash). Keyed on the
  // nonce so repeating the same reveal re-scrolls; displayPositions is read so a
  // reveal that lands with a new (pinned) commit set scrolls once rows exist.
  let lastRevealNonce = 0;
  $effect(() => {
    const req = revealRequest;
    // Re-run on resize so a reveal that arrived while hidden still lands.
    void scroll.height;
    if (!req || !scroll.container || req.nonce === lastRevealNonce) return;
    if (!displayPositions.has(req.hash) || !scroll.center(req.hash)) return;
    lastRevealNonce = req.nonce;
    navPath = [];
  });

  // HEAD's row index, recomputed only when the commit set or HEAD changes - not
  // on every scroll - so the offscreen check below stays O(1) per scroll frame
  // instead of re-scanning displayCommits each time it updates.
  const headRowIndex = $derived.by(() => {
    const headHash = commitStore.headHash;
    return headHash ? displayPositions.get(headHash) ?? -1 : -1;
  });

  // Tell the toolbar's "jump to HEAD" button whether HEAD is currently off-screen,
  // so it emphasizes itself only when scrolling is actually needed. Recomputed on
  // scroll (scroll.top), resize (scroll.height) and data changes (headRowIndex).
  // Guarded so we only notify the parent when the boolean actually flips.
  let lastHeadOffscreen: boolean | null = null;
  $effect(() => {
    const offscreen = scroll.isOffscreen(headRowIndex);
    if (offscreen !== lastHeadOffscreen) {
      lastHeadOffscreen = offscreen;
      onHeadOffscreenChange(offscreen);
    }
  });

  // Scroll HEAD into view (centered) when the toolbar button is clicked. The nonce
  // (not the hash) drives this so repeated clicks re-scroll even when HEAD hasn't
  // changed. The initial value (0) is skipped so opening the graph never jumps.
  let lastHeadJumpNonce = 0;
  $effect(() => {
    if (headJumpNonce !== lastHeadJumpNonce) {
      lastHeadJumpNonce = headJumpNonce;
      const headHash = commitStore.headHash;
      if (headHash) scroll.scrollIntoView(headHash, 'center');
    }
  });

  // A reload or repo switch replaces the commit set; drop the jump path so it can't
  // reference commits that are no longer present. Keyed on the commits
  // themselves, not the array: saving a file replaces only the uncommitted
  // row (a new array), which must not end the jump exploration.
  const commitSetKey = $derived.by(() => {
    const list = commitStore.commits;
    const first = list[0]?.hash === UNCOMMITTED_HASH ? 1 : 0;
    return `${uiStore.activeRepo}\0${list.length - first}\0${list[first]?.hash ?? ''}\0${list.at(-1)?.hash ?? ''}`;
  });
  $effect(() => {
    void commitSetKey;
    navPath = [];
  });

  // Clearing the selection (e.g. Esc deselects the commit and closes the bottom
  // panel) ends the current jump exploration, so drop the path too. The
  // keyboard focus ring goes with it: with nothing selected ↑/↓ restart from
  // the top, so a ring left on the old row would mark a position navigation no
  // longer continues from. This also matches a mouse-selected row, which never
  // shows the ring.
  $effect(() => {
    if (uiStore.selectedCommitHash === null) {
      navPath = [];
      focus.ring = null;
    }
  });

  let totalHeight = $derived(displayCommits.length * ROW_HEIGHT);

  // In huge repos (e.g. nixpkgs) hundreds of concurrent branches make the
  // graph wider than the viewport: rows then scroll sideways (see graphColumns).
  let columns: GraphColumns = $derived(graphColumns(displayLeftMargin, scroll.width, metaWidth));
  let horizontalScroll = $derived(columns.horizontalScroll);
  let contentWidth = $derived(columns.contentWidth);

  const range = $derived(scroll.range);
  let visibleCommits = $derived(
    displayCommits.slice(range.start, range.end).map((commit, i) => ({
      commit,
      index: range.start + i,
    }))
  );

  // ---- Keyboard focus ----
  // One tab stop for the whole list (roving tabindex): the selected row when it
  // is rendered, else the first rendered row. Tab enters/leaves the graph in one
  // step instead of walking every row; ↑/↓ move within it. Only that row's ref
  // badges follow it in the tab order, not every rendered row's.
  let tabStopHash = $derived.by(() => {
    const sel = uiStore.selectedCommitHash;
    if (sel && visibleCommits.some(v => v.commit.hash === sel)) return sel;
    return visibleCommits[0]?.commit.hash ?? null;
  });

  // A focused row scrolled out of the rendered window is destroyed without a
  // blur; drop its ring so it doesn't reappear on an unfocused row later.
  $effect(() => {
    if (focus.ring && !visibleCommits.some(v => v.commit.hash === focus.ring)) focus.ring = null;
  });

  // Rebuilt only when the paths change; a scroll frame then visits only the
  // chunks on screen instead of scanning every path of a long history.
  let pathChunks = $derived(buildPathChunks(displayPaths));

  // Path geometry never changes, only which paths are on screen does. Precompute the
  // SVG "d" string once per path (on data change) so scrolling never rebuilds them.
  let pathDs = $derived(displayPaths.map(p => buildPathD(p.points, uiStore.graphStyle, X_SCALE, ROW_HEIGHT)));

  let visiblePaths = $derived(visiblePathIndices(pathChunks, range.start, range.end).map(i => {
    const p = displayPaths[i];
    return { color: p.color, colorOverride: p.colorOverride, unreachable: p.unreachable, d: pathDs[i] };
  }));

  let linksSorted = $derived(linksSortedByStart(displayLinks));
  let visibleLinks = $derived(linksInView(displayLinks, linksSorted, range.start, range.end));
  // Dots are pushed 1:1 in commit order by the graph builder (dot[i].center.y === i + 0.5),
  // so slicing by [range.start, range.end) is equivalent to the previous y-range filter.
  let visibleDots = $derived(displayDots.slice(range.start, range.end));

  function foldOf(hash: string): Fold | undefined {
    const i = displayPositions.get(hash);
    return i !== undefined ? displayDots[i]?.fold : undefined;
  }

  // Same action as the "Load more commits" button, shared so auto-load sends an
  // identical request. The guards make it a no-op when there is nothing to load
  // or a request is already in flight; `loadingMore` is cleared by `setData`
  // when the response arrives, so it doubles as the in-flight flag.
  function loadMore() {
    if (!commitStore.hasMore || commitStore.loadingMore) return;
    commitStore.setLoadingMore(true);
    onLoadMore(commitStore.currentLimit + uiStore.loadMoreCount);
  }

  // Issue #61: with the opt-in setting on, fetch the next chunk as soon as the
  // user scrolls near the bottom. The check is O(1) per scroll event and always
  // a no-op when the setting is off, so the default stays button-only. Skipped
  // for search results (a fixed, non-paginated set) and while the graph is
  // still loading its first page.
  function maybeAutoLoadMore() {
    const { container } = scroll;
    if (!container || !uiStore.autoLoadHistory) return;
    if (!commitStore.hasMore || commitStore.loadingMore || commitStore.loading) return;
    if (isSearchActive) return;
    if (isNearBottom(container.scrollTop, container.clientHeight, container.scrollHeight)) loadMore();
  }

  // Derive the hovered row from the pointer's Y position over the whole scroll
  // surface. One coordinate-based handler covers the rows and the pinned meta
  // overlay alike, so they always resolve to the same row with no cross-element
  // enter/leave flicker.
  function handleRowHover(e: PointerEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const idx = Math.floor((e.clientY - rect.top) / ROW_HEIGHT);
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
  });

  function selectCommit(hash: string) {
    navPath = [];
    uiStore.selectSingle(hash);
  }

  function openContextMenu(e: MouseEvent, commit: Commit) {
    e.preventDefault();
    let items: MenuItem[];
    if (commit.hash === UNCOMMITTED_HASH) {
      items = buildUncommittedMenu(() => { contextMenu = null; });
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

  // After the target branch is checked out (with any stash), HEAD is the branch
  // tip; open the editor with the held base so getRebaseCommits(base)→base..HEAD
  // resolves correctly.
  onMount(() => {
    function handleCheckoutForRebase(msg: ExtensionMessage) {
      const resumeBase = modalStore.rebaseAfterCheckout;
      if (!resumeBase) { return; }
      const step = rebaseAfterCheckoutStep(msg);
      if (step === 'open') {
        modalStore.rebaseAfterCheckout = null;
        openInteractiveRebase(resumeBase);
        contextMenuHash = null;
      } else if (step === 'cancel') {
        modalStore.rebaseAfterCheckout = null;
        uiStore.exitMultiSelect();
        contextMenuHash = null;
      }
    }
    const stopListening = onHostMessage(handleCheckoutForRebase);
    return () => {
      stopListening();
      scroll.dispose();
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

  // Orchestration: when armed selection changes, request the right compare data.
  let lastCompareKey = '';
  $effect(() => {
    // Only fetch the comparison while the bottom panel is open — the panel hosts
    // CommitDetails, which is the listener for the compare/section responses.
    // Opening it via "View Changes" re-runs this effect and (re)loads the data.
    if (!uiStore.multiSelectArmed || !uiStore.showBottomPanel) { lastCompareKey = ''; return; }
    const req = compareRequest(uiStore.selectedCommitHashes, displayCommits);
    if (!req) { lastCompareKey = ''; return; }
    if (req.key === lastCompareKey) return;
    lastCompareKey = req.key;
    uiStore.comparing = true;
    uiStore.selectedCommitHash = null;
    uiStore.compareRef1 = req.ref1; uiStore.compareRef2 = req.ref2;
    vscode.postMessage(req.message);
  });

  // ←/→ fold and unfold the selected merge (#95), like a tree view.
  function handleFoldKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    // A file selected in the commit details takes ←/→ (folder folding).
    if (uiStore.commitFileSelected) return;
    if (modalStore.anyOpen || uiStore.multiSelectArmed || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTypingInField()) return;
    const hash = uiStore.selectedCommitHash;
    if (!hash) return;
    const fold = foldOf(hash);
    if (e.key === 'ArrowLeft' && fold === 'expanded') { e.preventDefault(); setMergeCollapsed(hash, true); }
    else if (e.key === 'ArrowRight' && fold === 'collapsed') { e.preventDefault(); setMergeCollapsed(hash, false); }
  }

  // Built once per graph change, not on every arrow keypress: a key repeat
  // over 100k commits would otherwise filter and scan the list each time.
  const navCommits = $derived(commitStore.graphCommits.filter(c => c.hash !== UNCOMMITTED_HASH));
  const navPositions = $derived(new Map(navCommits.map((c, i) => [c.hash, i])));

  function handleGraphNavKey(e: KeyboardEvent) {
    handleFoldKey(e);
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    // Ignore while a modal is open, a multi-select range is armed, or the user
    // is typing in an input (e.g. the search box).
    if (modalStore.anyOpen || uiStore.multiSelectArmed) return;
    // A file selected in the commit details takes plain ↑/↓ (file navigation).
    if (uiStore.commitFileSelected && !(e.ctrlKey || e.metaKey)) return;
    if (isTypingInField()) return;

    const dir = e.key === 'ArrowDown' ? 'down' : 'up';
    e.preventDefault();

    if (e.ctrlKey || e.metaKey) {
      const result = computeJumpTarget(navCommits, uiStore.selectedCommitHash, dir, navPath, MAX_JUMP_PATH, navPositions);
      navPath = result.path;
      if (result.target) {
        uiStore.selectSingle(result.target);
        scroll.scrollIntoView(result.target, 'edge');
        surfaceFailure(focus.focusRow(result.target));
      }
      return;
    }

    // Plain step abandons the jump exploration path.
    navPath = [];
    const target = computeNavigationTarget(navCommits, uiStore.selectedCommitHash, dir, navPositions);
    if (target) {
      uiStore.selectSingle(target);
      scroll.scrollIntoView(target, 'edge');
      surfaceFailure(focus.focusRow(target));
    }
  }

</script>

<svelte:window onresize={scroll.handleResize} onkeydown={(e) => {
  if (e.key === 'Escape') {
    // An Esc that closed something else (a modal, a menu, the search field or
    // its dropdowns) is spent: it must not also reset a bisect or leave the
    // multi-selection.
    if (e.defaultPrevented || modalStore.anyOpen || contextMenu) return;
    // Spent here too, so the app's Esc doesn't also close the details panel.
    if (bisect.bad) { e.preventDefault(); bisect.bad = null; }
    else if (bisectCulpritHash) { e.preventDefault(); vscode.postMessage({ type: 'bisectReset' }); }
    // 1st Esc closes the open bottom panel; 2nd Esc clears the selection.
    else if (uiStore.multiSelectArmed && uiStore.showBottomPanel) { uiStore.showBottomPanel = false; }
    else if (uiStore.multiSelectArmed) { uiStore.exitMultiSelect(); }
  } else {
    handleGraphNavKey(e);
  }
}} />

<div class="commit-graph" class:h-scroll={horizontalScroll} bind:this={scroll.container} onscroll={scroll.handleScroll} style="--date-col-width: {dateColWidth}px;">
  <div class="col-date date-measure" aria-hidden="true" bind:this={dateMeasureEl}></div>
  {#if commitStore.loading && !isSearchActive}
    <div class="empty-state"><span class="spinner"></span> {t('common.loadingCommits')}</div>
  {:else if commitStore.notGitRepo}
    <div class="empty-state">{t('graph.notGitRepo')}</div>
  {:else if displayCommits.length === 0}
    <div class="empty-state">{isSearchActive ? t('graph.noResults') : t('graph.noCommits')}</div>
  {:else}
    <!-- Column headers -->
    <div class="graph-header" bind:this={scroll.header} style={contentWidth ? `width: ${contentWidth}px;` : ''}>
      <div class="col-message">{t('graph.description')}</div>
      <div class="col-meta">
        <div class="col-author">{t('graph.author')}</div>
        <div class="col-hash">{t('graph.sha')}</div>
        <div class="col-date">{t('graph.date')}</div>
      </div>
    </div>

    <!-- Virtual scroll container -->
    <div
      class="scroll-content"
      style="height: {totalHeight}px; position: relative;{contentWidth ? ` width: ${contentWidth}px;` : ''}"
      role="presentation"
      onpointermove={handleRowHover}
      onpointerleave={() => { hoveredHash = null; }}
    >
      <GraphLines
        paths={visiblePaths}
        links={visibleLinks}
        dots={visibleDots}
        uncommittedDot={range.start === 0 && displayCommits[0]?.hash === UNCOMMITTED_HASH ? 0 : -1}
        width={columns.graphWidth}
        height={totalHeight}
        rowHeight={ROW_HEIGHT}
      />

      <FoldButtons dots={visibleDots} commits={visibleCommits} width={columns.graphWidth} height={totalHeight} onContextMenu={openContextMenu} />

      <!-- Commit rows -->
      <div
        class="visible-rows"
        style="position: absolute; top: {range.start * ROW_HEIGHT}px; width: 100%;"
        role="grid"
        aria-label={t('toolbar.history')}
        aria-rowcount={displayCommits.length}
        aria-multiselectable="true"
      >
        {#each visibleCommits as { commit, index } (commit.hash)}
          {@const dot = displayDots[index]}
          {@const nodeColor = dot ? resolveGraphColor(graphColorsStore.palette, dot.color, dot.colorOverride) : '#888'}
          <CommitRow
            {commit}
            {index}
            classes={rowStateClasses(commit, rowState)}
            {nodeColor}
            leftMargin={displayLeftMargin[index] ?? 0}
            unpushed={branchSets.currentBranchLocalOnly.has(commit.hash)}
            unpulled={branchSets.currentBranchRemoteAhead.has(commit.hash)}
            localBranches={localBranchMap}
            {remoteFilter}
            tabStop={tabStopHash === commit.hash}
            {horizontalScroll}
            {metaWidth}
            {clicks}
            {focus}
            drag={branchDrag}
            onContextMenu={openContextMenu}
          />
        {/each}
      </div>

      {#if horizontalScroll}
        <PinnedMeta commits={visibleCommits} {rowState} width={metaWidth} height={totalHeight} {clicks} onContextMenu={openContextMenu} />
      {/if}

    </div>

    {#if commitStore.hasMore && !isSearchActive}
      <LoadMoreButton label={t('graph.loadMore')} loading={commitStore.loadingMore} onclick={loadMore} />
    {/if}
  {/if}
</div>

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
    height: 100%;
    overflow-y: auto;
    overflow-x: auto;
    position: relative;
  }

  /* ---- Header ---- */
  .graph-header {
    display: flex;
    align-items: center;
    height: 32px;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border-color);
    font-size: 0.9em;
    font-weight: 600;
    text-transform: uppercase;
    color: var(--text-secondary);
    position: sticky;
    top: 0;
    z-index: 10;
  }

  .graph-header > div {
    padding: 0 10px;
  }

  .visible-rows {
    z-index: 1;
  }

  /* ---- Columns ---- */
  .commit-graph :global(.col-message) {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 0 10px;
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
    background-color: var(--bg-secondary);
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
    width: 120px;
    flex-shrink: 0;
    padding: 0 10px;
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .commit-graph :global(.col-date) {
    width: var(--date-col-width, 150px);
    flex-shrink: 0;
    padding: 0 10px;
    color: var(--text-secondary);
    white-space: nowrap;
    /* Right-aligned so locale/relative dates of varying length line up. */
    text-align: right;
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Off-screen twin of a date cell, used only to measure the column width. */
  .col-date.date-measure {
    position: absolute;
    top: 0;
    left: 0;
    width: auto;
    overflow: visible;
    visibility: hidden;
    pointer-events: none;
  }

  .commit-graph :global(.col-hash) {
    width: 75px;
    flex-shrink: 0;
    padding: 0 10px;
    font-family: var(--vscode-editor-font-family, monospace);
    color: var(--text-secondary);
    /* Large repos abbreviate hashes to 10-12 chars; clip so they never spill
       into the date column. */
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .graph-header .col-hash {
    font-family: inherit;
  }
</style>
