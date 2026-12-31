<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { slideMark } from '../../lib/actions/slide-mark';
  import { tooltip } from '../../lib/actions/tooltip';
  import { buildDiffLineMenu, type ReverseTarget } from '../../lib/diff-line-menu';
  import { buildCommitFileMenu, buildCommitFolderMenu, buildWorktreeFileMenu } from '../../lib/file-menu';
  import { t } from '../../lib/i18n/index.svelte';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import { fileHistoryStore } from '../../lib/stores/file-history.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { Commit, CommitDetailsTab } from '../../lib/types';
  import { CommitChanges } from '../../lib/utils/commit-changes.svelte';
  import { CommitFileSelection } from '../../lib/utils/commit-file-selection.svelte';
  import { CommitPreview } from '../../lib/utils/commit-preview.svelte';
  import type { FileSortKey } from '../../lib/utils/fileList';
  import { FileTreeState } from '../../lib/utils/file-tree-state.svelte';
  import type { FileTreeNode } from '../../lib/utils/fileTree';
  import { heldValue } from '../../lib/utils/held-value.svelte';
  import { onHostMessage } from '../../lib/utils/host-request';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import { fileKey, STAGED_PREFIX } from '../../../../src/git/uncommitted';
  import CommitHoverCard from '../common/CommitHoverCard.svelte';
  import ContextMenu, { type MenuItem } from '../common/ContextMenu.svelte';
  import CommitFilesPanel from './CommitFilesPanel.svelte';
  import CommitInfo from './CommitInfo.svelte';
  import type { MessageOverride } from './CommitMessage.svelte';
  import FileDiffView from './FileDiffView.svelte';
  import ColumnResizeHandle from '../common/ColumnResizeHandle.svelte';

  interface Props {
    commit?: Commit;
  }

  let { commit }: Props = $props();
  // Markdown or plain for the commit shown, kept across tab switches (see CommitInfo).
  let messageOverride = $state<MessageOverride | null>(null);

  const vscode = getVsCodeApi();

  /** The other worktree whose changes are shown, where `commit` is its row and no commit. */
  const worktree = $derived(commit?.uncommitted?.worktree ?? null);

  const changes = new CommitChanges(() => commit);
  /** The files as listed: those of the commit before until this one's are read. */
  const listed = heldValue(() => (changes.loaded ? changes.files : null));
  const tree = new FileTreeState(() => (listed.current ?? []).filter(f => !f.staged));
  // Only what isn't committed can be staged.
  const stagedTree = new FileTreeState(() => (listed.current ?? []).filter(f => f.staged), STAGED_PREFIX);
  const trees = $derived(worktree ? [{ title: t('details.staged'), tree: stagedTree }, { title: t('details.unstaged'), tree }] : [{ tree }]);
  const selection = new CommitFileSelection({ multiple: () => !!commit && !worktree, order: () => trees.flatMap(each => each.tree.shownFiles()), opensInEditor: () => combined, open: openFileDiff });
  const preview = new CommitPreview();

  /** The open context menu; `row` is the file or folder it is about. */
  let menu = $state<{ x: number; y: number; items: MenuItem[]; compact?: boolean; row?: string } | null>(null);

  // The stash this commit represents, if any (graph rows for stashes carry a
  // ref of type 'stash' named `stash@{N}`).
  const stashRef = $derived(commit?.refs?.find(r => r.type === 'stash') ?? null);
  const stashIndex = $derived.by(() => {
    const m = stashRef?.name?.match(/^stash@\{(\d+)\}$/);
    return m ? Number(m[1]) : null;
  });

  // Reversing against the working tree is offered only for a real commit that
  // isn't a stash (stashes offer "restore" instead). Gates every reverse callback
  // passed to FileDiffView and the tree's "Reverse File" action.
  const canReverse = $derived(!!commit && stashIndex === null && !worktree);

  const FILES_PANEL_WIDTH = { initial: 300, min: 120, max: 480 };
  let filesPanelWidth = $state(FILES_PANEL_WIDTH.initial);
  // svelte-ignore state_referenced_locally
  let activeTab = $state<CommitDetailsTab>(commit && stashIndex === null && !worktree ? uiStore.commitDetailsDefaultTab : 'changes');
  // gitGraphPlus.commitDetails.layout 'combined' (#135): a commit's details sit
  // beside its files with no tabs, and a click opens the file's diff in the
  // editor. A comparison and the changes of a worktree have no details to
  // show, so they keep the tabbed view.
  const combined = $derived(uiStore.commitDetailsLayout === 'combined' && !!commit && !worktree && !(uiStore.commitDetailFullscreen && uiStore.fullscreenForDiff));

  const selectedDiff = $derived(changes.diffOf(selection.current));
  const selectedSections = $derived(changes.sectionsOf(selection.current));
  // The combined layout shows no diff to wait for.
  const waitingFor = $derived(selection.current && !combined ? changes.waitingFor(selection.current) : null);

  onMount(() => onHostMessage(msg => {
    if (msg.type === 'commitData') preview.receive(msg.payload.commit);
    else changes.receive(msg);
  }));

  onDestroy(() => {
    selection.cancelCollapse();
    // A hover-preview timer may still be pending when the panel closes; without
    // this it fires post-unmount and posts a now-pointless getCommitData.
    preview.leave();
  });

  // Request commit diff only when hash actually changes (not on object reference changes from fullRefresh)
  $effect(() => {
    const hash = commit?.hash ?? '';
    if (hash !== changes.hash) {
      changes.load(hash);
      selection.select(null);
      if (hash) {
        // A pending tab request for this commit wins; a stash opens on its
        // changes (as from the sidebar). Otherwise the tab in view stays, to
        // go through the changes of one commit after another:
        // gitGraphPlus.commitDetails.defaultTab (#72) is only for a panel that opens.
        const req = untrack(() => uiStore.detailsTabRequest);
        if (req && sameCommit(req.hash, hash)) {
          activeTab = req.tab;
          uiStore.detailsTabRequest = null;
        } else if (untrack(() => stashIndex !== null || worktree)) {
          activeTab = 'changes';
        }
      }
    }
  });

  // Apply a one-shot tab request (sidebar stash click opens on Changes) when
  // its commit is already shown; otherwise the selection effect above picks
  // it up once that commit is selected.
  $effect(() => {
    const req = uiStore.detailsTabRequest;
    if (req && changes.hash && sameCommit(req.hash, changes.hash)) {
      activeTab = req.tab;
      uiStore.detailsTabRequest = null;
    }
  });

  $effect(() => {
    const file = uiStore.fileDiffRequest;
    if (file === null) return;
    uiStore.fileDiffRequest = null;
    if (changes.has(file)) showDiffOf(file);
  });

  // Opened for its diff, but of no file in particular (a stash).
  $effect(() => {
    if (!uiStore.commitDetailFullscreen || !uiStore.fullscreenForDiff || changes.files.length === 0) return;
    untrack(() => { if (selection.current === null) showDiffOf(fileKey(changes.files[0])); });
  });

  /** The file whose history the graph marks, as the commit shown calls it. */
  const historyFile = $derived(fileHistoryStore.commits?.paths[changes.hash] ?? null);

  // Stepping through a file's history shows what each commit did to it.
  $effect(() => {
    const file = historyFile;
    if (file === null || !changes.has(file)) return;
    untrack(() => showDiffOf(file));
  });

  function showDiffOf(file: string) {
    activeTab = 'changes';
    selection.select(file);
  }

  // Hashes may arrive abbreviated on one side.
  function sameCommit(a: string, b: string): boolean {
    return a.startsWith(b) || b.startsWith(a);
  }

  // Compare mode keeps changes.hash === '' across successive comparisons, so the
  // hash-based reset above never fires when the user switches compare target.
  // Clear the stale file list/diffs the moment the compare refs change, so the
  // panel doesn't show the previous comparison's files until the new data lands.
  $effect(() => {
    // Track the compare target; only meaningful while comparing with no commit.
    const r1 = uiStore.compareRef1;
    const r2 = uiStore.compareRef2;
    if (!commit && uiStore.comparing) {
      // Read r1/r2 above so this effect re-runs whenever they change.
      void r1; void r2;
      changes.clear();
      selection.select(null);
    }
  });

  // Fetch the opened file's diff. The combined layout has none to fill.
  $effect(() => { if (selection.current && !combined) changes.requestDiff(selection.current); });
  $effect(() => { if (selection.current) changes.requestCompareDiff(selection.current); });
  $effect(() => { if (selection.current) changes.requestSections(selection.current); });

  // A file of a worktree can be put back or committed there meanwhile. It is
  // shown until the user asks for the new state (changes.outdated).
  $effect(() => {
    const file = selection.current;
    if (worktree && file && changes.loaded && !changes.diffOf(file) && !changes.has(file)) selection.select(null);
  });

  // Mirror the local file selection into the store so the global Esc handler can
  // tell whether a file is selected. Cleared on unmount so a closed panel never
  // leaves the flag stuck on. The file whose history is shown counts as none:
  // the arrow keys are to step through the commits, not through this one's files.
  $effect(() => {
    uiStore.commitFileSelected = selection.current !== null && selection.current !== historyFile;
    return () => { uiStore.commitFileSelected = false; };
  });

  // When Esc asks to clear the selection (via the store signal), drop the local
  // selection. The panel stays open; only the file/preview is deselected.
  let lastClearSignal = uiStore.clearCommitFileSelectionSignal;
  $effect(() => {
    const signal = uiStore.clearCommitFileSelectionSignal;
    if (signal !== lastClearSignal) {
      lastClearSignal = signal;
      selection.select(null);
      // The clicked file/dir button still holds focus; Esc is a keyboard event,
      // so :focus-visible would draw an outline on it after deselecting. Blur it.
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.classList.contains('file-item') || active.classList.contains('dir-item'))) {
        active.blur();
      }
    }
  });

  // Auto-expand all directories when files change
  $effect(() => {
    if (changes.files.length === 0) return;
    tree.expandAll();
    stagedTree.expandAll();
  });

  /** Open a changed file's diff in the editor, for whatever this view shows:
   *  a commit, a comparison of two refs, a ref against the working tree. */
  function openFileDiff(key: string) {
    const { path, oldPath, staged } = changes.fileOf(key);
    if (commit) {
      vscode.postMessage({ type: 'openDiff', payload: { file: path, oldPath, staged, commitHash: commit.hash } });
    } else if (uiStore.comparing && uiStore.compareRef1 && uiStore.compareRef2) {
      vscode.postMessage({ type: 'openDiff', payload: { file: path, oldPath, ref1: uiStore.compareRef1, ref2: uiStore.compareRef2 } });
    } else if (uiStore.comparing && uiStore.compareRef1) {
      vscode.postMessage({ type: 'openDiff', payload: { file: path, oldPath, ref1: uiStore.compareRef1, ref2: 'working' } });
    }
  }

  // Single entry point for every reverse action. Omitting hunkIndex reverses the
  // whole file; omitting lineIndices reverses the whole hunk (see patch-builder).
  function postReverse({ commitHash, file, hunkIndex, lineIndices }: { commitHash: string; file: string; hunkIndex?: number; lineIndices?: number[] }) {
    vscode.postMessage({ type: 'reverseCommitChanges', payload: { commit: commitHash, file, oldPath: changes.oldPathOf(file), hunkIndex, lineIndices } });
  }

  // Right-click on a diff line (committed view). FileDiffView hands us the
  // location and the hunk; the menu lives here, with the file tree's.
  function openLineMenu(target: ReverseTarget) {
    const items = buildDiffLineMenu(target, {
      copy: text => { vscode.postMessage({ type: 'copyToClipboard', payload: { text } }); menu = null; },
      reverse: lineIndices => { postReverse({ commitHash: target.commitHash, file: target.file, hunkIndex: target.hunkIndex, lineIndices }); menu = null; },
    });
    menu = { x: target.x, y: target.y, items };
  }

  function openSortMenu(e: MouseEvent): void {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const options: Array<[FileSortKey, string]> = [
      ['path', t('details.sortByPath')],
      ['name', t('details.sortByName')],
      ['status', t('details.sortByStatus')],
    ];
    menu = {
      x: rect.left,
      y: rect.bottom,
      compact: true,
      items: options.map(([key, label]) => ({
        label,
        icon: uiPrefs.fileSortKey === key ? 'check' : 'blank',
        action: () => { uiPrefs.set({ fileSortKey: key }); menu = null; },
      })),
    };
  }

  function openFileMenu(e: MouseEvent, key: string) {
    e.preventDefault();
    const { path, oldPath, staged } = changes.fileOf(key);
    const items = commit && worktree ? buildWorktreeFileMenu(path, { row: commit.hash, oldPath, staged, openDiff: () => openFileDiff(key) }) : buildCommitFileMenu(path, {
      commit,
      stashIndex,
      canReverse,
      selectedPaths: selection.paths,
      lfsFiles: changes.lfsFileSet,
      lfsLocks: changes.lfsLockMap,
      oldPathOf: file => changes.oldPathOf(file),
      openDiff: openFileDiff,
      reverseFile: (hash, file) => postReverse({ commitHash: hash, file }),
    });
    menu = { x: e.clientX, y: e.clientY, items, row: key };
  }

  function openFolderMenu(e: MouseEvent, node: FileTreeNode) {
    e.preventDefault();
    if (!commit || worktree) return;
    menu = { x: e.clientX, y: e.clientY, items: buildCommitFolderMenu(node.path, commit, stashIndex), row: node.path };
  }
</script>

{#snippet filesPanel()}
  <CommitFilesPanel
    {changes}
    files={listed.current}
    {trees}
    {selection}
    width={filesPanelWidth}
    {combined}
    canSelectFolders={!!commit && !worktree}
    menuRow={menu?.row ?? null}
    onOpenDiff={openFileDiff}
    onSortMenu={openSortMenu}
    onFileMenu={openFileMenu}
    onFolderMenu={openFolderMenu}
  />
{/snippet}

<div class="commit-details">
  <!-- Top tabs -->
  <div class="top-tabs underline-tabs" use:slideMark={activeTab}>
    {#if combined}
      <span class="top-title">{t('details.commit')}</span>
    {:else}
      {#if commit && !worktree}
        <button class="top-tab" class:active={activeTab === 'commit'} aria-pressed={activeTab === 'commit'} onclick={() => { activeTab = 'commit'; }}>
          {t('details.commit')}
        </button>
      {/if}
      <button class="top-tab" class:active={activeTab === 'changes'} aria-pressed={activeTab === 'changes'} onclick={() => { activeTab = 'changes'; }}>
        {t('details.changes')} {#if listed.current}<span class="tab-count count-pill motion-content">{listed.current.length}</span>{/if}
      </button>
    {/if}
    <div class="tabs-actions">
      {#if worktree}
        <button class="tab-action-btn icon-btn" aria-label={t('graph.openWorktree')} use:tooltip={t('graph.openWorktree')} onclick={() => vscode.postMessage({ type: 'openWorktreeInNewWindow', payload: { path: worktree.path } })}>
          <i class="codicon codicon-folder-opened"></i>
        </button>
      {/if}
      <button class="tab-action-btn icon-btn" aria-label={uiStore.commitDetailFullscreen ? t('details.restore') : t('details.fullscreen')} use:tooltip={uiStore.commitDetailFullscreen ? t('details.restore') : t('details.fullscreen')} onclick={() => { uiStore.commitDetailFullscreen = !uiStore.commitDetailFullscreen; uiStore.fullscreenForDiff = false; }}>
        <i class="codicon {uiStore.commitDetailFullscreen ? 'codicon-chevron-down' : 'codicon-chevron-up'}"></i>
      </button>
      <button class="tab-action-btn icon-btn" aria-label={t('common.close')} use:tooltip={t('common.close')} onclick={() => { if (!uiStore.multiSelectArmed) { uiStore.selectCommit(null); } uiStore.showBottomPanel = false; uiStore.commitDetailFullscreen = false; }}>
        <i class="codicon codicon-close"></i>
      </button>
    </div>
  </div>

  {#if combined && commit}
    {@const c = commit}
    <div class="combined-content">
      <div class="commit-tab-content combined-info">
        <CommitInfo commit={c} signature={changes.signature} bind:messageOverride onParentEnter={preview.enter} onParentLeave={preview.leave} />
      </div>
      <ColumnResizeHandle bind:width={filesPanelWidth} {...FILES_PANEL_WIDTH} column="right" label={t('details.resizeFiles')} />
      {@render filesPanel()}
    </div>

  <!-- Commit tab -->
  {:else if activeTab === 'commit' && commit && !worktree}
    {@const c = commit}
    <div class="commit-tab-content motion-content">
      <CommitInfo commit={c} signature={changes.signature} changed={{ files: listed.current?.length ?? null, lines: changes.totalLines }} bind:messageOverride onParentEnter={preview.enter} onParentLeave={preview.leave} />
    </div>

  <!-- Changes tab -->
  {:else if activeTab === 'changes'}
    <div class="changes-tab-content motion-content">
      {@render filesPanel()}
      <ColumnResizeHandle bind:width={filesPanelWidth} {...FILES_PANEL_WIDTH} column="left" label={t('details.resizeFiles')} />

      {#if selectedSections.length > 0}
        <div class="sections-pane">
          {#each selectedSections as sec (sec.commit)}
            <FileDiffView
              diff={sec.diff}
              commitHash={sec.commit}
              stacked
              heading={{ hash: sec.shortHash, subject: sec.subject }}
              onReverse={canReverse ? openLineMenu : undefined}
              onReverseHunk={canReverse ? postReverse : undefined}
              onReverseLines={canReverse ? postReverse : undefined}
            />
          {/each}
        </div>
      {:else if selectedDiff}
        <FileDiffView
          diff={selectedDiff}
          commitHash={worktree ? undefined : commit?.hash}
          worktree={commit && worktree ? { head: worktree.head, row: commit.hash, staged: !!changes.fileOf(selection.current ?? '').staged } : undefined}
          compare={!commit && uiStore.comparing && uiStore.compareRef1 ? { ref1: uiStore.compareRef1, ref2: uiStore.compareRef2 } : undefined}
          onReverse={canReverse ? openLineMenu : undefined}
          onReverseHunk={canReverse ? postReverse : undefined}
          onReverseLines={canReverse ? postReverse : undefined}
        />
      {:else if waitingFor === 'loading'}
        <div class="empty-state motion-wait"><span class="spinner"></span> {t('common.loading')}</div>
      {:else if waitingFor === 'failed'}
        <div class="empty-state">{t('common.loadFailed')}</div>
      {/if}
    </div>

  {/if}
</div>

{#if menu}
  <ContextMenu
    x={menu.x}
    y={menu.y}
    items={menu.items}
    compact={menu.compact}
    onClose={() => { menu = null; }}
  />
{/if}

{#if preview.shown}
  <CommitHoverCard
    commit={preview.shown.commit}
    at={preview.shown.at}
    onClose={preview.leave}
  />
{/if}

<style>
  /* In the place of the diff, beside the files. */
  .changes-tab-content > .empty-state {
    flex: 1;
    min-width: 0;
  }

  .commit-details {
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    font-size: var(--text-base);
  }

  /* ── Top tabs ── */
  .top-tabs {
    flex-shrink: 0;
    height: 3.4rem;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border-color);
  }

  .tabs-actions {
    display: flex;
    align-items: center;
    gap: 0.2rem;
    margin-left: auto;
    padding-right: 0.8rem;
  }

  /* The combined layout's one view: a title, not a tab to switch. */
  .top-title {
    display: flex;
    align-items: center;
    padding: 0 var(--gutter);
    font-weight: 600;
  }

  /* ── Commit tab ── */
  .commit-tab-content {
    flex: 1;
    overflow-y: auto;
    padding: 1.2rem 1.4rem;
  }

  .changes-tab-content {
    flex: 1;
    display: flex;
    min-height: 0;
    overflow: hidden;
  }

  .combined-content {
    flex: 1;
    display: flex;
    min-height: 0;
    overflow: hidden;
  }

  .combined-info {
    min-width: 0;
  }

  .sections-pane { flex: 1; min-width: 0; overflow-y: auto; display: flex; flex-direction: column; }
</style>
