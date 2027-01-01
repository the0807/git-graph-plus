<script lang="ts">
  import { onMount } from 'svelte';
  import BisectBanner from './components/common/BisectBanner.svelte';
  import Reflog from './components/common/Reflog.svelte';
  import SearchBar from './components/common/SearchBar.svelte';
  import StatsView from './components/common/StatsView.svelte';
  import CommitGraph from './components/graph/CommitGraph.svelte';
  import BottomPanel from './components/layout/BottomPanel.svelte';
  import ConflictBanner from './components/layout/ConflictBanner.svelte';
  import DetailsResizeHandle from './components/layout/DetailsResizeHandle.svelte';
  import ErrorBar from './components/layout/ErrorBar.svelte';
  import PausedBanner from './components/layout/PausedBanner.svelte';
  import FileHistoryBanner from './components/layout/FileHistoryBanner.svelte';
  import GraphBanner from './components/layout/GraphBanner.svelte';
  import Toolbar from './components/layout/Toolbar.svelte';
  import ModalHost from './components/modals/ModalHost.svelte';
  import PipelinesView from './components/pipelines/PipelinesView.svelte';
  import { fadeOnChange } from './lib/actions/fade-on-change';
  import { handleAppShortcut } from './lib/app-shortcuts';
  import { showInGraph } from './lib/show-in-graph';
  import { branchStore } from './lib/stores/branches.svelte';
  import { commitStore } from './lib/stores/commits.svelte';
  import { dateFormatStore } from './lib/stores/date-format.svelte';
  import { flowStore } from './lib/stores/flow.svelte';
  import { graphColorsStore } from './lib/stores/graph-colors.svelte';
  import { t } from './lib/i18n/index.svelte';
  import { fileHistoryStore } from './lib/stores/file-history.svelte';
  import { BOTTOM_PANEL_DEFAULT_RATIO, BOTTOM_PANEL_MAX_RATIO, BOTTOM_PANEL_MIN_RATIO, uiStore } from './lib/stores/ui.svelte';
  import { AppMessages } from './lib/utils/app-messages.svelte';
  import { GraphFilters } from './lib/utils/graph-filters.svelte';
  import { scheduleHighlighterWarmup } from './lib/utils/highlighter';
  import { shortHash } from './lib/utils/hash-abbrev.svelte';
  import { onHostMessage } from './lib/utils/host-request';
  import { OperationStatus } from './lib/utils/operation-status.svelte';
  import { rememberView, resumeView } from './lib/view-memory';
  import { getVsCodeApi } from './lib/vscode-api';
  import { leaveCopy } from './lib/leave-copy';
  import { followMotionSetting } from './lib/motion.svelte';
  import { followFullscreen } from './lib/utils/panel-resize-motion.svelte';

  const vscode = getVsCodeApi();

  // Before the first render, or the graph would show for a moment.
  const { limit: savedLimit } = resumeView();
  $effect(rememberView);

  const filters = new GraphFilters();
  const operation = new OperationStatus();
  const messages = new AppMessages(filters, operation, handleJumpToHead);

  let searchMatchedHashes = $state<Set<string> | null>(null);
  let searchNavigateHash = $state<string | null>(null);
  let headOffscreen = $state(false);
  let headJumpNonce = $state(0);
  let resizing = $state(false);

  // Role colors of the graph color scheme, for modal pills and ref badges (#85).
  $effect(() => {
    for (const [name, value] of Object.entries(graphColorsStore.cssVars)) {
      document.documentElement.style.setProperty(name, value);
    }
  });

  // The detail panel opens only for a commit that is actually loaded. A hash
  // can be selected before (or without) its commit being in the store, e.g. a
  // parent link outside the loaded range; rendering the panel then would show
  // an empty pane with no close button (issue #74).
  let detailPanelOpen = $derived(
    uiStore.showBottomPanel
      && (uiStore.comparing || (!!uiStore.selectedCommitHash && !!commitStore.getCommit(uiStore.selectedCommitHash)))
  );

  const graphShown = $derived(uiStore.viewMode === 'graph' && !(uiStore.commitDetailFullscreen && detailPanelOpen));

  // HEAD's row can't be seen: scrolled away, folded (#95), left out by a filter,
  // or further down than the loaded commits.
  const headAway = $derived(graphShown && !branchStore.outdated && commitStore.commits.length > 0
    && (headOffscreen || (commitStore.headHash === null && branchStore.head.hash !== '')));

  function handleKeydown(e: KeyboardEvent) {
    handleAppShortcut(e, filters.refreshAll);
  }

  followMotionSetting();

  let bottomArea: HTMLDivElement | undefined = $state();
  followFullscreen(() => bottomArea, () => uiStore.commitDetailFullscreen);

  onMount(() => {
    const stopListening = onHostMessage(msg => messages.receive(msg));
    // Settings posted before this listener existed were dropped; ask for them again.
    vscode.postMessage({ type: 'webviewReady' });
    const cancelHighlighterWarmup = scheduleHighlighterWarmup();

    // Request initial data
    commitStore.setLoading(true);
    vscode.postMessage({ type: 'getLog', payload: savedLimit === null ? {} : { limit: savedLimit } });
    vscode.postMessage({ type: 'getBranches' });
    vscode.postMessage({ type: 'getRepoList' });

    // Refresh conflict status when webview becomes visible
    let shownAt = -Infinity;
    function handleVisibility() {
      if (document.hidden) return;
      // A tab that is shown gets the focus too: once will do.
      const again = performance.now() - shownAt < 1000;
      shownAt = performance.now();
      if (operation.conflict && !again) {
        vscode.postMessage({ type: 'refreshConflicts' });
      }
    }
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);

    // Keyboard shortcuts
    window.addEventListener('keydown', handleKeydown);
    const stopDateClock = dateFormatStore.startClock();
    return () => {
      stopDateClock();
      stopListening();
      window.removeEventListener('keydown', handleKeydown);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
      cancelHighlighterWarmup();
    };
  });

  // After webviewReady, which starts from the graph.
  $effect(() => vscode.postMessage({ type: 'setView', payload: { view: uiStore.viewMode } }));

  function handleSearchResults(hashes: Set<string> | null, options?: { keepNavigation: boolean }) {
    searchMatchedHashes = hashes;
    // A re-run over reloaded commits keeps the current result while it still matches.
    if (!options?.keepNavigation || !searchNavigateHash || !hashes?.has(searchNavigateHash)) searchNavigateHash = null;
  }

  function handleSearchNavigate(hash: string) {
    searchNavigateHash = hash;
    // Found in the history beyond the loaded commits, or folded away.
    if (!commitStore.getCommit(hash)) showInGraph(hash, true);
  }

  // Banner Clear: back to the normal graph.
  function leaveSlice() {
    uiStore.slice = null;
    filters.reload();
  }

  // Search-bar toggle (#95): the extension re-renders the loaded log, no git call.
  function toggleSimplifyGraph() {
    vscode.postMessage({ type: 'setSimplifyGraph', payload: { enabled: !commitStore.simplifyGraph } });
  }

  // Search-bar toggle (#64): the extension persists the setting, then posts
  // the new state and refreshes the graph with or without reflog commits.
  // No loading state: swapping the graph for the spinner and back made the
  // toggle flash; the current graph stays until the refreshed one arrives.
  function toggleReflogCommits() {
    vscode.postMessage({ type: 'toggleReflogCommits', payload: { enabled: !uiStore.showReflogCommits } });
  }

  function handleJumpToHead() {
    jumpToHead(() => headJumpNonce++);
  }

  // The branch in the toolbar: also from another view, or from details over the
  // whole page. The graph isn't there yet then, and a reveal waits for it.
  function goToHead() {
    if (graphShown) { handleJumpToHead(); return; }
    uiStore.viewMode = 'graph';
    uiStore.commitDetailFullscreen = false;
    jumpToHead(hash => uiStore.requestReveal(hash));
  }

  function jumpToHead(scroll: (hash: string) => void) {
    const hash = commitStore.headHash ?? branchStore.head.hash;
    if (commitStore.headHash !== null || commitStore.hiddenHashes.has(hash)) commitStore.ensureVisible(hash, () => scroll(hash));
    // Further down than the loaded commits, or left out by the filters.
    else if (hash) vscode.postMessage({ type: 'revealCommitInGraph', payload: { hash, scrollOnly: true, clearFilters: true } });
  }
</script>

<div class="app-container motion-open" class:resizing>
  <Toolbar onRefresh={filters.refreshAll} {headAway} onGoToHead={goToHead} />

  {#if operation.conflict}
    <ConflictBanner conflict={operation.conflict} pending={operation.pending} onContinue={(op) => operation.run('continue', op)} />
  {/if}

  {#if operation.paused && !operation.conflict}
    <PausedBanner operation={operation.paused} pending={operation.pending} onContinue={(op) => operation.run('continue', op)} />
  {/if}

  {#if uiStore.errorMessage}
    <ErrorBar />
  {/if}

  <div class="content-area" use:fadeOnChange={uiStore.viewMode}>
    {#if uiStore.viewMode === 'graph'}
      {#if uiStore.slice}
        <GraphBanner icon="pin" title={t('graph.pinnedBanner')} text={shortHash(uiStore.slice.hash)} onClear={leaveSlice} />
      {/if}
      {#if fileHistoryStore.path !== null}
        <FileHistoryBanner />
      {/if}
      {#if !messages.bisect}
        <SearchBar
          onResults={handleSearchResults}
          onNavigate={handleSearchNavigate}
          remotes={branchStore.remotes.map(r => r.name)}
          remoteFilter={filters.remotes}
          onFilterChange={(remotes) => filters.setRemotes(remotes)}
          branches={branchStore.branches}
          branchFilter={filters.branches}
          onBranchFilterChange={(branches) => filters.setBranches(branches)}
          showReflogCommits={uiStore.showReflogCommits}
          onToggleReflogCommits={toggleReflogCommits}
          simplifyGraph={commitStore.simplifyGraph}
          onToggleSimplifyGraph={toggleSimplifyGraph}
        />
      {/if}
      {#if messages.bisect}
        <BisectBanner
          state={messages.bisect}
          onReset={() => {
            vscode.postMessage({ type: 'bisectReset' });
          }}
        />
      {/if}
      {#if graphShown}
        <!-- Its copy stays behind the details panel until that has grown over it. -->
        <div class="graph-area motion-under" out:leaveCopy>
          <CommitGraph searchMatchedHashes={searchMatchedHashes ?? fileHistoryStore.matched} {searchNavigateHash} revealRequest={uiStore.revealRequest} headJumpNonce={headJumpNonce} onHeadOffscreenChange={(v) => headOffscreen = v} bisectActive={messages.bisect !== null} bisectCulpritHash={messages.bisect?.phase === 'found' ? messages.bisect.culprit : null} remoteFilter={filters.remotes} onLoadMore={filters.request} />
        </div>
      {/if}
      {#if detailPanelOpen}
        {#if !uiStore.commitDetailFullscreen}
          <DetailsResizeHandle bind:ratio={uiStore.bottomPanelRatio} min={BOTTOM_PANEL_MIN_RATIO} max={BOTTOM_PANEL_MAX_RATIO} initial={BOTTOM_PANEL_DEFAULT_RATIO} label={t('details.resizePanel')} bind:resizing />
        {/if}
        <div class="bottom-area" bind:this={bottomArea} class:fullscreen={uiStore.commitDetailFullscreen} style={uiStore.commitDetailFullscreen ? '' : `height: ${uiStore.bottomPanelRatio * 100}%;`}>
          <BottomPanel />
        </div>
      {/if}
    {:else if uiStore.viewMode === 'pipelines'}
      <div class="pipelines-container">
        <PipelinesView />
      </div>
    {:else if uiStore.viewMode === 'log'}
      <div class="log-container">
        <Reflog active={uiStore.viewMode === 'log'} onShowInGraph={showInGraph} />
      </div>
    {:else if uiStore.viewMode === 'stats'}
      <div class="stats-container">
        <StatsView />
      </div>
    {/if}
  </div>
</div>

<ModalHost flowConfig={flowStore.config} onAbortOperation={(op) => operation.run('abort', op)} />

<style>
  .app-container {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    overflow: hidden;
  }

  .app-container.resizing {
    cursor: ns-resize;
    user-select: none;
  }

  .content-area {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }

  .graph-area {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .pipelines-container, .log-container, .stats-container {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .bottom-area {
    position: relative;
    overflow: hidden;
    flex-shrink: 0;
    border-top: 1px solid var(--border-color);
  }

  .bottom-area.fullscreen {
    flex: 1;
    border-top: none;
  }
</style>
