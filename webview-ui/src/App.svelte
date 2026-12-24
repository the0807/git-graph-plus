<script lang="ts">
  import { CHECKED_OUT, LOCAL_SOURCE } from '../../src/git/source-filter';
  import ModalHost from './components/modals/ModalHost.svelte';
  import { onHostMessage } from './lib/utils/host-request';
  import type { ExtensionMessage } from './lib/vscode-api';
  import { shortHash } from './lib/utils/hash-abbrev.svelte';
  import { isShortcutKey } from './lib/utils/shortcut-key';
  import { onMount, onDestroy } from 'svelte';
  import { slide } from 'svelte/transition';
  import { prefersReducedMotion } from 'svelte/motion';
  import { getVsCodeApi } from './lib/vscode-api';
  import { commitStore } from './lib/stores/commits.svelte';
  import { branchStore } from './lib/stores/branches.svelte';
  import { flowStore } from './lib/stores/flow.svelte';
  import { uiStore, BOTTOM_PANEL_MIN_RATIO, BOTTOM_PANEL_MAX_RATIO } from './lib/stores/ui.svelte';
  import { t } from './lib/i18n/index.svelte';
  import { separatorKeyValue } from './lib/separator-keys';
  import { conflictOpLabel } from './lib/conflict-op-label';
  import CommitGraph from './components/graph/CommitGraph.svelte';
  import BottomPanel from './components/layout/BottomPanel.svelte';
  import Toolbar from './components/layout/Toolbar.svelte';
  import SearchBar from './components/common/SearchBar.svelte';
  import Reflog from './components/common/Reflog.svelte';
  import StatsView from './components/common/StatsView.svelte';
  import { modalStore } from './lib/stores/modals.svelte';
  import { openHostModal } from './lib/host-modal';
  import { endsConflict } from './lib/ends-conflict';
  import { dateFormatStore } from './lib/stores/date-format.svelte';
  import { graphColorsStore } from './lib/stores/graph-colors.svelte';
  import { signatureStore } from './lib/stores/signatures.svelte';
  import BisectBanner from './components/common/BisectBanner.svelte';
  import type { BisectState, CommitGraphData, ConflictFileStatus, ConflictSource, OperationType, PausableOperation } from './lib/types';
  import { tooltip } from './lib/actions/tooltip';
  import { applyStoreMessage } from './lib/store-messages';
  import { showInGraph } from './lib/show-in-graph';
  import { warmHighlighterLanguages } from './lib/utils/highlighter';
  import { trackDrag } from './lib/utils/drag';

  // Banners slide in and out, unless the OS asks for reduced motion.
  const bannerSlideMs = $derived(prefersReducedMotion.current ? 0 : 150);

  const vscode = getVsCodeApi();

  let bisect = $state<BisectState | null>(null);
  let searchMatchedHashes = $state<Set<string> | null>(null);
  let searchNavigateHash = $state<string | null>(null);
  // A reveal (sidebar stash click) that arrived before the first graph load;
  // replayed after the next normal logData so it can find the commit in place.
  let pendingRevealHash: string | null = null;

  let headOffscreen = $state(false);
  let headJumpNonce = $state(0);
  let remoteFilter = $state<string[]>([]);
  let branchFilter = $state<string[]>([]);
  let resizing = $state(false);
  let conflict = $state<{ operation: ConflictSource; files: ConflictFileStatus[] } | null>(null);
  let pausedOp = $state<PausableOperation | null>(null);
  // Set while a continue/abort request is in flight. The banner stays up until
  // the extension reports the outcome (complete, paused again, a new conflict
  // or an error) instead of assuming success on click.
  let pendingOp = $state<{ kind: 'continue' | 'abort'; operation: OperationType } | null>(null);

  function runOperation(kind: 'continue' | 'abort', operation: OperationType) {
    if (pendingOp) return;
    pendingOp = { kind, operation };
    vscode.postMessage({ type: kind === 'continue' ? 'continueOperation' : 'abortOperation' });
  }

  function scheduleHighlighterWarmup(): () => void {
    const run = () => warmHighlighterLanguages(['vue', 'svelte', 'astro']);
    const win = window as Window & {
      requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (win.requestIdleCallback) {
      const handle = win.requestIdleCallback(run, { timeout: 2500 });
      return () => win.cancelIdleCallback?.(handle);
    }
    const handle = window.setTimeout(run, 1000);
    return () => window.clearTimeout(handle);
  }

  // Non-shared modals (unique to Activity Bar)

  // Expose the branch-badge bar thickness globally so every badge surface
  // (graph, commit details, modal pills) scales with the setting consistently.
  $effect(() => {
    document.documentElement.style.setProperty('--badge-bar-width', `${uiStore.badgeBarWidth}px`);
  });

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

  // After the graph is replaced (refresh, rebase, amend, filter change), the
  // previously selected commit may no longer exist in the new list. Clear such
  // stale selections so the bottom panel closes instead of staying open, empty,
  // and without a way to dismiss it (issue #74). Returns whether the whole
  // selection was dropped.
  function pruneInvalidSelection(): boolean {
    if (uiStore.multiSelectArmed) {
      const valid = uiStore.selectedCommitHashes.filter((h) => commitStore.getCommit(h));
      if (valid.length !== uiStore.selectedCommitHashes.length) {
        if (valid.length === 0) {
          uiStore.exitMultiSelect();
          uiStore.commitDetailFullscreen = false;
          return true;
        }
        uiStore.selectedCommitHashes = valid;
      }
      return false;
    }
    if (uiStore.selectedCommitHash && !commitStore.getCommit(uiStore.selectedCommitHash)) {
      uiStore.selectCommit(null);
      // Like the close button / Esc: don't let the next selection reopen the
      // panel straight into fullscreen.
      uiStore.commitDetailFullscreen = false;
      return true;
    }
    return false;
  }

  // After a rebase or a reset the graph follows HEAD. A selection the
  // operation rewrote away moves to HEAD, so the details panel shows the new
  // commit; a selection still in the graph is kept and the graph only scrolls.
  function revealHeadAfterOperation(selectionDropped: boolean) {
    const head = commitStore.headHash;
    if (!head) return;
    if (!selectionDropped) { handleJumpToHead(); return; }
    commitStore.ensureVisible(head, () => {
      uiStore.selectCommit(head);
      uiStore.requestReveal(head);
    });
  }

  /** Show a new log: drop a selection it no longer holds, and let a failed
   *  signature batch retry for rows still on screen. True when the selection
   *  was dropped. */
  function applyLog(data: CommitGraphData): boolean {
    commitStore.setData(data);
    const selectionDropped = pruneInvalidSelection();
    signatureStore.retryFailed();
    return selectionDropped;
  }

  onMount(() => {
    function handleMessage(msg: ExtensionMessage) {
      if (applyStoreMessage(msg)) return;
      switch (msg.type) {
        case 'logData':
          if (msg.payload.remoteFilter !== undefined) remoteFilter = msg.payload.remoteFilter;
          if (msg.payload.branches !== undefined) branchFilter = msg.payload.branches;
          applyLog(msg.payload);
          if (msg.payload.pinnedHash) {
            // "Show in Graph" landed a pinned slice: select and scroll to the commit.
            uiStore.pinnedHash = msg.payload.pinnedHash;
            // selectCommit, not selectSingle: a reveal must never toggle the
            // selection off when the commit is already selected.
            uiStore.selectCommit(msg.payload.pinnedHash);
            uiStore.requestReveal(msg.payload.pinnedHash);
          } else {
            // A normal payload ends any pinned view.
            uiStore.pinnedHash = null;
            if (pendingRevealHash) {
              const hash = pendingRevealHash;
              pendingRevealHash = null;
              showInGraph(hash);
            }
          }
          break;
        case 'branchData':
          branchStore.setData(msg.payload);
          break;
        case 'fullRefresh':
          remoteFilter = msg.payload.logData.remoteFilter ?? [];
          branchFilter = msg.payload.logData.branches ?? [];
          branchStore.setData(msg.payload.branchData);
          {
            const selectionDropped = applyLog(msg.payload.logData);
            // A full refresh carries a normal (unpinned) graph, so end any
            // pinned view — otherwise the banner would outlive the pin.
            uiStore.pinnedHash = null;
            if (msg.payload.revealHead) revealHeadAfterOperation(selectionDropped);
          }
          break;
        case 'repoList':
          // Signature cache is per repo; drop it when the active repo changes.
          if (msg.payload.active !== uiStore.activeRepo) signatureStore.clear();
          // A switch from another repo (not the first list, which can arrive
          // after the mount's conflict check): the conflict or pause belongs to
          // the repo left behind, and the host reports the new repo's own.
          if (uiStore.activeRepo && msg.payload.active !== uiStore.activeRepo) {
            conflict = null;
            pausedOp = null;
            pendingOp = null;
            // So does an open modal: confirming it would act on the new repo.
            modalStore.closeAll();
          }
          uiStore.repos = msg.payload.repos;
          uiStore.activeRepo = msg.payload.active;
          commitStore.notGitRepo = false;
          break;
        case 'tagDetailsData':
          modalStore.openTagDetails(msg.payload.name, msg.payload.message);
          break;
        case 'conflictData':
          conflict = msg.payload;
          pendingOp = null;
          break;
        case 'notGitRepo':
          commitStore.notGitRepo = true;
          commitStore.setLoading(false);
          break;
        case 'error':
          uiStore.setError(msg.payload.message);
          // Only a failed log read ends the graph's loading (or Load more's);
          // a fetch or stats failure meanwhile leaves it running.
          if (msg.payload.source === 'getLog') {
            commitStore.setLoading(false);
            commitStore.setLoadingMore(false);
          }
          if (msg.payload.source === 'continueOperation' || msg.payload.source === 'abortOperation') pendingOp = null;
          // Close only the modal that originated the failing operation. An
          // unrelated background failure (e.g. a getStats refresh) used to
          // close any in-progress modal — including one the user was
          // composing form data into — which silently destroyed their input.
          modalStore.closeForSource(msg.payload.source);
          break;
        case 'bisectState':
          bisect = msg.payload.state;
          break;
        case 'operationPaused':
          pausedOp = msg.payload.operation;
          // Continuing out of a conflict can stop at the next edit step:
          // the conflict is resolved, so swap to the pause banner.
          conflict = null;
          pendingOp = null;
          break;
        case 'operationComplete':
          if (msg.payload.operation === 'bisectReset') {
            bisect = null;
          }
          if (msg.payload.operation === 'copied') {
            vscode.postMessage({ type: 'showNotification', payload: { message: t('copiedToClipboard') } });
          }
          if (msg.payload.operation === 'continue' && pendingOp?.kind === 'continue') {
            vscode.postMessage({ type: 'showNotification', payload: { message: t('conflict.resolveSuccess', { operation: conflictOpLabel(pendingOp.operation) }) } });
          }
          // Only the continue/abort itself (or what ends the conflict) settles
          // a pending one; a copied hash or a fetch meanwhile must not.
          if (endsConflict(msg.payload.operation)) {
            pendingOp = null;
            pausedOp = null;
            conflict = null;
          }
          break;
        case 'showModal':
          openHostModal(msg.payload);
          break;
        case 'revealCommit':
          if (msg.payload.detailsTab) uiStore.detailsTabRequest = { hash: msg.payload.hash, tab: msg.payload.detailsTab };
          if (commitStore.commits.length === 0) {
            pendingRevealHash = msg.payload.hash;
          } else {
            showInGraph(msg.payload.hash);
          }
          if (msg.payload.fullscreen) uiStore.showFileDiff(null);
          else uiStore.endFileDiff();
          break;
      }
    }

    const stopListening = onHostMessage(handleMessage);
    // Settings posted before this listener existed were dropped; ask for them again.
    vscode.postMessage({ type: 'webviewReady' });
    const cancelHighlighterWarmup = scheduleHighlighterWarmup();

    // Request initial data
    commitStore.setLoading(true);
    vscode.postMessage({ type: 'getLog', payload: {} });
    vscode.postMessage({ type: 'getBranches' });
    vscode.postMessage({ type: 'getRepoList' });

    // Refresh conflict status when webview becomes visible
    function handleVisibility() {
      if (!document.hidden && conflict) {
        vscode.postMessage({ type: 'refreshConflicts' });
      }
    }
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);

    // Keyboard shortcuts
    window.addEventListener('keydown', handleGlobalKeydown);
    const stopDateClock = dateFormatStore.startClock();
    return () => {
      stopDateClock();
      stopListening();
      window.removeEventListener('keydown', handleGlobalKeydown);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
      cancelHighlighterWarmup();
    };
  });

  function handleGlobalKeydown(e: KeyboardEvent) {
    // An open modal owns the keyboard: Ctrl+F would move focus behind it,
    // Ctrl+1/2/3 would switch the view under it.
    const ctrl = (e.ctrlKey || e.metaKey) && !e.defaultPrevented && !modalStore.anyOpen;

    if (ctrl && isShortcutKey(e, '1')) { e.preventDefault(); uiStore.viewMode = 'graph'; }
    if (ctrl && isShortcutKey(e, '2')) { e.preventDefault(); uiStore.viewMode = 'log'; }
    if (ctrl && isShortcutKey(e, '3')) { e.preventDefault(); uiStore.viewMode = 'stats'; }

    if (ctrl && isShortcutKey(e, 'f') && uiStore.viewMode === 'graph') {
      e.preventDefault();
      const searchInput = document.querySelector<HTMLInputElement>('.search-input');
      searchInput?.focus();
    }

    if (ctrl && isShortcutKey(e, 'r')) {
      e.preventDefault();
      // As the toolbar's Refresh button: not while a fetch, pull or push runs,
      // whose spinner and disabled buttons the refresh would take over.
      if (!uiStore.operating) manualRefresh();
    }

    // A file selected in the commit-details panel takes the first Esc: deselect
    // it and leave the panel open. The next Esc (no file selected) closes it.
    if (e.key === 'Escape' && !e.defaultPrevented && !modalStore.anyOpen && !uiStore.multiSelectArmed && uiStore.showBottomPanel && uiStore.commitFileSelected) {
      e.preventDefault();
      uiStore.requestClearCommitFileSelection();
      return;
    }

    // Multi-select Esc is handled in CommitGraph (1st Esc closes the panel, 2nd clears the selection).
    if (e.key === 'Escape' && !e.defaultPrevented && !modalStore.anyOpen && !uiStore.multiSelectArmed && uiStore.showBottomPanel && (uiStore.selectedCommitHash || uiStore.comparing)) {
      e.preventDefault();
      if (uiStore.commitDetailFullscreen) {
        uiStore.commitDetailFullscreen = false;
      } else {
        // selectCommit(null) clears the whole selection (incl. selectedCommitHashes
        // and compare state) so the row highlight is fully removed.
        uiStore.selectCommit(null);
        uiStore.showBottomPanel = false;
      }
    }
  }

  function handleSearchResults(hashes: Set<string> | null, options?: { keepNavigation: boolean }) {
    searchMatchedHashes = hashes;
    // A re-run over reloaded commits keeps the current result while it still matches.
    if (!options?.keepNavigation || !searchNavigateHash || !hashes?.has(searchNavigateHash)) searchNavigateHash = null;
  }

  function handleSearchNavigate(hash: string) {
    searchNavigateHash = hash;
  }

  // Banner Clear: drop the pin and reload the normal (unpinned) graph.
  function clearPinnedGraph() {
    uiStore.pinnedHash = null;
    reloadLog();
  }

  /** Ask for the log up to `limit` commits under the current filters. Every getLog
   *  after the first carries them: the host reads a missing filter as none (#136). */
  function requestLog(limit: number | undefined) {
    vscode.postMessage({ type: 'getLog', payload: {
      limit,
      branches: branchFilter.length > 0 ? branchFilter : undefined,
      remoteFilter: remoteFilter.length > 0 ? remoteFilter : undefined,
    }});
  }

  /** Reload the graph under the current filters, keeping the loaded window size.
   *  `keepGraph` leaves the current one up meanwhile: the spinner in its place
   *  would lose the scroll position. */
  function reloadLog(keepGraph = false) {
    if (!keepGraph || commitStore.commits.length === 0) commitStore.setLoading(true);
    requestLog(commitStore.currentLimit || undefined);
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
    const head = commitStore.headHash ?? branchStore.head.hash;
    if (head) commitStore.ensureVisible(head, () => headJumpNonce++);
    else headJumpNonce++;
  }

  function handleFilterChange(filter: string[]) {
    remoteFilter = filter;
    if (filter.length > 0) {
      branchFilter = branchFilter.filter(name => {
        if (name === CHECKED_OUT) return filter.includes(LOCAL_SOURCE);
        const b = branchStore.branches.find(b => b.name === name);
        if (!b) return false;
        return b.remote ? filter.includes(b.remote) : filter.includes(LOCAL_SOURCE);
      });
    }
    reloadLog();
  }

  function handleBranchFilterChange(branches: string[]) {
    branchFilter = branches;
    reloadLog();
  }

  // Draggable resize handle - track active listeners for cleanup
  let resizeCleanup: (() => void) | null = null;

  function startResize(e: MouseEvent) {
    e.preventDefault();
    resizing = true;
    const startRatio = uiStore.bottomPanelRatio;
    const container = (e.currentTarget as HTMLElement).parentElement;
    const containerHeight = container?.clientHeight || window.innerHeight;
    resizeCleanup = trackDrag(e, (_dx, dy) => {
      const nextRatio = startRatio - dy / containerHeight;
      uiStore.bottomPanelRatio = Math.max(BOTTOM_PANEL_MIN_RATIO, Math.min(BOTTOM_PANEL_MAX_RATIO, nextRatio));
    }, {
      onEnd: () => {
        resizing = false;
        resizeCleanup = null;
      },
    });
  }

  function handleResizeKey(e: KeyboardEvent) {
    const next = separatorKeyValue(e, {
      value: uiStore.bottomPanelRatio, min: BOTTOM_PANEL_MIN_RATIO, max: BOTTOM_PANEL_MAX_RATIO, step: 0.05, increase: 'ArrowUp',
    });
    if (next !== null) uiStore.bottomPanelRatio = next;
  }

  onDestroy(() => { resizeCleanup?.(); });

  /** What the toolbar's Refresh and Ctrl+R both do: reload the graph and the
   *  refs, rescan the workspace's repositories, and re-ask the LFS lock
   *  server, in case it failed earlier and has since gained lock support (#70). */
  function manualRefresh() {
    uiStore.operating = 'refresh';
    reloadLog(true);
    vscode.postMessage({ type: 'getBranches' });
    vscode.postMessage({ type: 'getRepoList', payload: { rescan: true } });
    vscode.postMessage({ type: 'getLfsFiles', payload: { recheckLocks: true } });
  }
</script>

<div class="app-container" class:resizing>
  <Toolbar onRefresh={manualRefresh} />

  {#if conflict}
    <div class="conflict-banner banner-card" transition:slide={{ duration: bannerSlideMs }}>
      <div class="conflict-header">
        <div class="conflict-info">
          <i class="codicon codicon-warning conflict-icon"></i>
          <span class="conflict-title">
            <strong>{t('conflict.banner.title', { operation: conflictOpLabel(conflict.operation) })}</strong>
          </span>
          <span class="conflict-count">{t('conflict.banner.resolved', { resolved: conflict.files.filter(f => f.resolved).length, total: conflict.files.length })}</span>
        </div>
        <!-- Local changes have no operation to abort or continue: the banner
             closes once every file is staged. -->
        {#if conflict.operation !== 'local-changes'}
        {@const operation = conflict.operation}
        <div class="conflict-actions">
          <button class="banner-btn danger" disabled={!!pendingOp} aria-busy={pendingOp?.kind === 'abort'} onclick={() => { modalStore.openAbortConfirm(operation); }}>
            {#if pendingOp?.kind === 'abort'}<span class="spinner banner-spinner"></span>{:else}<i class="codicon codicon-discard"></i>{/if} {t('conflict.abort')}
          </button>
          <button class="banner-btn success" disabled={!!pendingOp || conflict.files.some(f => !f.resolved)} aria-busy={pendingOp?.kind === 'continue'} onclick={() => runOperation('continue', operation)}>
            {#if pendingOp?.kind === 'continue'}<span class="spinner banner-spinner"></span>{:else}<i class="codicon codicon-check"></i>{/if} {t('conflict.banner.resolve')}
          </button>
        </div>
        {/if}
      </div>
      <div class="conflict-files">
        {#each conflict.files as file}
          <!-- Separate sibling buttons: a button must not contain another
               interactive element (screen readers lose it, and Enter on the
               inner one also fired the outer "open file"). -->
          <div class="conflict-file-row" class:resolved={file.resolved}>
            <button class="conflict-file" onclick={() => vscode.postMessage({ type: 'openConflictFile', payload: { file: file.path } })}>
              {#if file.resolved}
                <i class="codicon codicon-check conflict-file-status resolved-icon"></i>
              {:else}
                <i class="codicon codicon-warning conflict-file-status unresolved-icon"></i>
              {/if}
              <span class="conflict-file-path">
                {#if file.path.includes('/')}
                  <span class="conflict-file-dir">{file.path.substring(0, file.path.lastIndexOf('/') + 1)}</span>{file.path.substring(file.path.lastIndexOf('/') + 1)}
                {:else}
                  {file.path}
                {/if}
              </span>
            </button>
            {#if !file.resolved}
              <button type="button" class="conflict-stage-hint" aria-label={t('conflict.markResolved')} onclick={() => vscode.postMessage({ type: 'stageFile', payload: { file: file.path } })} use:tooltip={t('conflict.markResolved')}>
                <i class="codicon codicon-check"></i>
              </button>
            {/if}
            <!-- Mouse shortcut for the same action as the row button; kept out of
                 the tab order and the accessibility tree to avoid a duplicate. -->
            <button type="button" class="conflict-open-icon" tabindex="-1" aria-hidden="true" onclick={() => vscode.postMessage({ type: 'openConflictFile', payload: { file: file.path } })} use:tooltip={t('conflict.openFile')}>
              <i class="codicon codicon-go-to-file"></i>
            </button>
          </div>
        {/each}
      </div>
    </div>
  {/if}

  {#if pausedOp && !conflict}
    <div class="rebase-pause-banner banner-card" transition:slide={{ duration: bannerSlideMs }}>
      <i class="codicon codicon-debug-pause"></i>
      <span>{pausedOp === 'rebase' ? t('rebase.pause.message') : t('sequence.pause.message', { operation: conflictOpLabel(pausedOp) })}</span>
      <div class="rebase-pause-actions">
        <button class="banner-btn" disabled={!!pendingOp} aria-busy={pendingOp?.kind === 'continue'} onclick={() => pausedOp && runOperation('continue', pausedOp)}>
          {#if pendingOp?.kind === 'continue'}<span class="spinner banner-spinner"></span>{/if}{t('rebase.pause.continue')}
        </button>
        <button class="banner-btn danger" disabled={!!pendingOp} aria-busy={pendingOp?.kind === 'abort'} onclick={() => pausedOp && modalStore.openAbortConfirm(pausedOp)}>
          {#if pendingOp?.kind === 'abort'}<span class="spinner banner-spinner"></span>{/if}{t('rebase.pause.abort')}
        </button>
      </div>
    </div>
  {/if}

  {#if uiStore.errorMessage}
    <div class="error-bar banner-card" role="alert" transition:slide={{ duration: bannerSlideMs }}>
      <i class="codicon codicon-error error-icon"></i>
      <span class="error-text">{uiStore.errorMessage ?? ''}</span>
      <button class="error-dismiss" onclick={() => uiStore.setError(null)} title={t('common.dismiss')}>
        <i class="codicon codicon-close"></i>
      </button>
    </div>
  {/if}

  <div class="content-area">
    {#if uiStore.viewMode === 'graph'}
      {#if uiStore.pinnedHash}
        <div class="pinned-banner banner-card" transition:slide={{ duration: bannerSlideMs }}>
          <i class="codicon codicon-pin pinned-icon"></i>
          <span class="pinned-text">{t('graph.pinnedBanner', { hash: shortHash(uiStore.pinnedHash) })}</span>
          <button class="banner-btn pinned-clear" onclick={clearPinnedGraph}>{t('graph.clearPinned')}</button>
        </div>
      {/if}
      {#if !bisect}
        <SearchBar
          onResults={handleSearchResults}
          onNavigate={handleSearchNavigate}
          remotes={branchStore.remotes.map(r => r.name)}
          {remoteFilter}
          onFilterChange={handleFilterChange}
          branches={branchStore.branches}
          {branchFilter}
          onBranchFilterChange={handleBranchFilterChange}
          {headOffscreen}
          onJumpToHead={handleJumpToHead}
          showReflogCommits={uiStore.showReflogCommits}
          onToggleReflogCommits={toggleReflogCommits}
          simplifyGraph={commitStore.simplifyGraph}
          onToggleSimplifyGraph={toggleSimplifyGraph}
        />
      {/if}
      {#if bisect}
        <BisectBanner
          state={bisect}
          onReset={() => {
            vscode.postMessage({ type: 'bisectReset' });
          }}
        />
      {/if}
      {#if !(uiStore.commitDetailFullscreen && detailPanelOpen)}
        <div class="graph-area">
          <CommitGraph {searchMatchedHashes} {searchNavigateHash} revealRequest={uiStore.revealRequest} headJumpNonce={headJumpNonce} onHeadOffscreenChange={(v) => headOffscreen = v} bisectActive={bisect !== null} bisectCulpritHash={bisect?.phase === 'found' ? bisect.culprit : null} {remoteFilter} onLoadMore={requestLog} />
        </div>
      {/if}
      {#if detailPanelOpen}
        {#if !uiStore.commitDetailFullscreen}
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
          <div
            class="resize-handle-h"
            role="separator"
            tabindex="0"
            aria-orientation="horizontal"
            aria-label={t('details.resizePanel')}
            aria-valuenow={Math.round(uiStore.bottomPanelRatio * 100)}
            aria-valuemin={Math.round(BOTTOM_PANEL_MIN_RATIO * 100)}
            aria-valuemax={Math.round(BOTTOM_PANEL_MAX_RATIO * 100)}
            onmousedown={startResize}
            onkeydown={handleResizeKey}
          >
            <div class="resize-handle-line"></div>
          </div>
        {/if}
        <div class="bottom-area" class:fullscreen={uiStore.commitDetailFullscreen} style={uiStore.commitDetailFullscreen ? '' : `height: ${uiStore.bottomPanelRatio * 100}%;`}>
          <BottomPanel />
        </div>
      {/if}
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

<ModalHost flowConfig={flowStore.config} onAbortOperation={(operation) => runOperation('abort', operation)} />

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

  .error-bar {
    display: flex;
    align-items: center;
    padding: 7px 8px 7px 12px;
    background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
    border: 1px solid var(--vscode-inputValidation-errorBorder, #be1100);
    gap: 8px;
  }

  .error-icon {
    flex-shrink: 0;
    font-size: 14px;
    color: var(--vscode-errorForeground, #f48771);
  }

  .error-text {
    flex: 1;
    min-width: 0;
    word-break: break-word;
    white-space: pre-wrap;
    line-height: 1.5;
  }

  .error-dismiss {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2px;
    background: none;
    border: none;
    cursor: pointer;
    color: inherit;
    opacity: 0.6;
    border-radius: 3px;
    font-size: 14px;
  }

  .error-dismiss:hover {
    opacity: 1;
    background: var(--vscode-toolbar-hoverBackground, rgba(255,255,255,0.1));
  }

  /* ---- Rebase pause banner ---- */
  .rebase-pause-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    background: color-mix(in srgb, var(--status-purple) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-purple) 30%, transparent);
    color: var(--status-purple);
  }

  .rebase-pause-actions {
    display: flex;
    gap: 6px;
    margin-left: auto;
  }

  /* ---- Pinned-commit banner (reflog "Show in Graph") ---- */
  .pinned-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    background: color-mix(in srgb, var(--vscode-focusBorder, #007fd4) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--vscode-focusBorder, #007fd4) 30%, transparent);
    color: var(--text-primary);
  }

  .pinned-icon {
    color: var(--vscode-focusBorder, #007fd4);
    font-size: 14px;
    flex-shrink: 0;
  }

  .pinned-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pinned-clear {
    flex-shrink: 0;
  }

  /* ---- Conflict banner ---- */
  .conflict-banner {
    background: color-mix(in srgb, var(--status-warning) 6%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-warning) 25%, transparent);
  }

  .conflict-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 14px;
  }

  .conflict-info {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .conflict-icon {
    color: var(--status-warning);
    font-size: 14px;
  }

  .conflict-title {
    color: var(--text-primary);
    font-size: 13px;
  }

  .conflict-title strong {
    text-transform: capitalize;
  }

  .conflict-count {
    font-size: 12px;
    background: color-mix(in srgb, var(--status-warning) 15%, transparent);
    padding: 1px 6px;
    border-radius: 8px;
    color: var(--status-warning);
  }

  .conflict-actions {
    display: flex;
    gap: 6px;
    flex-shrink: 0;
  }

  .conflict-files {
    display: flex;
    flex-direction: column;
    padding: 0 14px 8px;
    gap: 1px;
    max-height: 220px;
    overflow-y: auto;
  }

  .conflict-file {
    display: flex;
    align-items: center;
    gap: 8px;
    /* Right padding comes from the row, after the sibling action buttons. */
    padding: 4px 0 4px 8px;
    background: transparent;
    border: none;
    border-radius: 4px;
    color: var(--text-primary);
    font-size: 13px;
    font-family: inherit;
    cursor: pointer;
    flex: 1;
    min-width: 0;
    text-align: left;
  }

  .conflict-file-status {
    font-size: 12px;
    width: 16px;
    height: 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 3px;
    flex-shrink: 0;
  }

  .unresolved-icon {
    color: var(--status-warning);
    background: color-mix(in srgb, var(--status-warning) 15%, transparent);
  }

  .conflict-file-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-right: 8px;
    border-radius: 4px;
  }

  .conflict-file-row:hover {
    background: color-mix(in srgb, var(--status-warning) 8%, transparent);
  }

  .conflict-file-row.resolved {
    opacity: 0.6;
  }

  .conflict-stage-hint {
    display: inline-flex;
    opacity: 0;
    padding: 1px 4px;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: var(--status-success);
    cursor: pointer;
    flex-shrink: 0;
    font-size: 13px;
    font-family: inherit;
  }

  .conflict-file-row:hover .conflict-stage-hint,
  .conflict-file-row:focus-within .conflict-stage-hint {
    opacity: 1;
  }

  .conflict-stage-hint:hover {
    background: color-mix(in srgb, var(--status-success) 20%, transparent);
  }

  .resolved-icon {
    color: var(--status-success);
    background: color-mix(in srgb, var(--status-success) 15%, transparent);
  }

  .conflict-file-path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .conflict-file-dir {
    color: var(--text-secondary);
  }

  .conflict-open-icon {
    display: inline-flex;
    opacity: 0;
    padding: 0;
    border: none;
    background: transparent;
    font-size: 14px;
    color: var(--text-secondary);
    cursor: pointer;
    flex-shrink: 0;
  }

  .conflict-file-row:hover .conflict-open-icon,
  .conflict-file-row:focus-within .conflict-open-icon {
    opacity: 1;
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

  .log-container, .stats-container {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .resize-handle-h {
    height: 12px;
    cursor: ns-resize;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
  }

  .resize-handle-line {
    width: 80px;
    height: 4px;
    border-radius: 2px;
    background: var(--border-color);
    transition: background 0.15s, width 0.15s;
  }

  .resize-handle-h:focus-visible { outline: none; }
  .resize-handle-h:focus-visible .resize-handle-line,
  .resize-handle-h:hover .resize-handle-line {
    background: var(--vscode-focusBorder, #007fd4);
    width: 120px;
  }

  .bottom-area {
    overflow: hidden;
    flex-shrink: 0;
    border-top: 1px solid var(--border-color);
  }

  .bottom-area.fullscreen {
    flex: 1;
    border-top: none;
  }

  :global(.vsg-tooltip) {
    position: fixed;
    z-index: 9999;
    background: var(--vscode-editorHoverWidget-background, #252526);
    color: var(--vscode-editorHoverWidget-foreground, #cccccc);
    border: 1px solid var(--vscode-editorHoverWidget-border, #454545);
    border-radius: 3px;
    padding: 3px 8px;
    font-size: calc(var(--vscode-font-size, 13px) - 2px);
    line-height: 1.5;
    white-space: nowrap;
    pointer-events: none;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
  }
</style>
