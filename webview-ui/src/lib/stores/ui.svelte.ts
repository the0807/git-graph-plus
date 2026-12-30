import type { GraphSlice, InteractiveRebaseMode, GraphStyle, RepoInfo, TreeIndentGuides, CommitDetailsLayout, CommitDetailsTab } from '../types';
import type { Operating } from '../operating';
import { resetToFresh } from './reset-store';

export const BOTTOM_PANEL_DEFAULT_RATIO = 0.5;
export const BOTTOM_PANEL_MIN_RATIO = 0.2;
export const BOTTOM_PANEL_MAX_RATIO = 0.7;

class UiStore {
  selectedCommitHash = $state<string | null>(null);
  /** Raw, as it is only ever replaced: a proxy costs a signal per commit of a long range. */
  selectedCommitHashes = $state.raw<string[]>([]);
  anchorHash = $state<string | null>(null);
  multiSelectArmed = $state(false);
  commitDetailFullscreen = $state(false);
  /** Full screen was asked for to show a file's diff, so the panel shows it
   *  also in the combined layout, which has none otherwise. */
  fullscreenForDiff = $state(false);
  /** One-shot: the file whose diff the details panel is to show. */
  fileDiffRequest = $state<string | null>(null);
  /** `file` null: the first one of the commit being shown. */
  showFileDiff(file: string | null) {
    this.fileDiffRequest = file;
    this.fullscreenForDiff = true;
    this.commitDetailFullscreen = true;
  }
  /** Leave the full screen a diff was asked for in, not one the user chose. */
  endFileDiff() {
    if (this.fullscreenForDiff) this.commitDetailFullscreen = false;
    this.fullscreenForDiff = false;
  }
  /** Whether the editor offers a folder dialog. */
  canPickFolder = $state(true);
  /** The file name extensions the editor can preview, in lower case and without the dot. */
  previewExtensions = $state<string[]>([]);
  comparing = $state(false);
  compareRef1 = $state<string | null>(null);
  compareRef2 = $state<string | null>(null);
  viewMode = $state<'graph' | 'pipelines' | 'log' | 'stats'>('graph');
  // Non-null while the graph shows the history of a commit outside the loaded
  // window in its place. Cleared by any normal logData payload or by the
  // banner's Clear action.
  slice = $state.raw<GraphSlice | null>(null);
  // Scroll-only request for CommitGraph (Show in Graph, parent links, stash
  // reveal). Kept apart from the search navigation, which also paints the
  // search highlight. The nonce re-scrolls on repeats of the same hash.
  revealRequest = $state<{ hash: string; nonce: number } | null>(null);
  requestReveal(hash: string) {
    this.revealRequest = { hash, nonce: (this.revealRequest?.nonce ?? 0) + 1 };
  }
  // Where a parent-link jump started, so the graph can mark that row. Marked
  // only while the jump's target is still selected: selecting anything else
  // drops the mark without any clearing hook.
  private jump = $state<{ origin: string; target: string } | null>(null);
  /** A parent-link jump from `from` to `to`. Following parents on from the
   *  target keeps the first commit of the chain marked. */
  noteJump(from: string, to: string) {
    // jumpOrigin is set only while the last target is still selected.
    const chained = this.jump !== null && this.jumpOrigin !== null && from === this.jump.target;
    this.jump = { origin: chained && this.jump ? this.jump.origin : from, target: to };
  }
  /** The marked jump origin, or null when the jump target is no longer selected. */
  get jumpOrigin(): string | null {
    return this.jump && this.selectedCommitHash === this.jump.target ? this.jump.origin : null;
  }
  // One-shot request for the commit details panel to open a given tab (e.g.
  // Changes for a sidebar stash click). CommitDetails applies and clears it.
  // Carries the commit it is for: the selection may land before or after the
  // request (async reveal), and it must override that commit's default tab.
  detailsTabRequest = $state<{ hash: string; tab: CommitDetailsTab } | null>(null);
  // Mirrors workbench.tree.indent / renderIndentGuides so the details file tree
  // indents and draws guides like VS Code's own trees.
  treeIndent = $state(8);
  treeIndentGuides = $state<TreeIndentGuides>('onHover');
  bottomPanelRatio = $state(BOTTOM_PANEL_DEFAULT_RATIO);
  showBottomPanel = $state(true);
  sidebarWidth = $state(220);
  errorMessage = $state<string | null>(null);
  repos = $state<RepoInfo[]>([]);
  activeRepo = $state('');
  homeDir = $state('');
  operating = $state<Operating | null>(null);
  /** Columns a tab takes in a diff (VS Code's `editor.tabSize`). */
  tabSize = $state(4);
  graphStyle = $state<GraphStyle>('rounded');
  // Issue #61: when true, scrolling near the bottom of the graph fetches the
  // next chunk automatically. On by default; the extension posts the setting.
  autoLoadHistory = $state(true);
  /** The graph has more lanes than fit beside the messages, and scrolls sideways. */
  graphIsWide = $state(false);
  // gitGraphPlus.commitDetails.defaultTab (#72): tab the details panel opens on.
  commitDetailsDefaultTab = $state<CommitDetailsTab>('commit');
  // gitGraphPlus.commitDetails.layout (#135): 'combined' shows a commit's
  // details beside its files, without tabs; a file's diff opens in the editor.
  commitDetailsLayout = $state<CommitDetailsLayout>('tabs');
  // Issue #64: graph also shows commits only the reflog remembers (dimmed).
  // Mirrors gitGraphPlus.showReflogCommits, which the extension posts.
  showReflogCommits = $state(false);
  // Issue #73: mirrors gitGraphPlus.showSignatureStatus (default on); the graph
  // fetches icons lazily through signatureStore only while this is true.
  showSignatureStatus = $state(true);
  /** Mirrors gitGraphPlus.showPipelineStatus: the CI status icons in the graph. */
  showPipelineStatus = $state(true);
  /** Mirrors gitGraphPlus.showPullRequests: the pull requests on branch badges. */
  showPullRequests = $state(true);
  /** Mirrors gitGraphPlus.animations; read it through motionOff() (lib/motion.svelte.ts). */
  animations = $state(true);
  // Issue #133: mirrors gitGraphPlus.renderMarkdownInGraph (default on).
  renderMarkdownInGraph = $state(true);
  /** Mirrors gitGraphPlus.showCommitBody: the start of the body after a subject in the graph. */
  showCommitBody = $state(false);
  // Issue #134: mirror gitGraphPlus.doubleClickCheckout.{commitRow,refBadge} (default on).
  dblClickCheckoutCommitRow = $state(true);
  dblClickCheckoutRefBadge = $state(true);
  interactiveRebaseMode = $state<InteractiveRebaseMode>('ui');
  // True while a file is selected in the commit-details panel. Owned (synced)
  // by CommitDetails; read by the global Esc handler so the first Esc deselects
  // the file instead of closing the whole panel.
  commitFileSelected = $state(false);
  // Bumped to ask CommitDetails to clear its current file selection. CommitDetails
  // watches this counter (it can't be cleared from here — the selection is its
  // local state).
  clearCommitFileSelectionSignal = $state(0);
  private errorTimer: ReturnType<typeof setTimeout> | null = null;

  requestClearCommitFileSelection() {
    this.clearCommitFileSelectionSignal++;
  }

  selectCommit(hash: string | null) {
    this.multiSelectArmed = false;
    this.selectedCommitHash = hash;
    this.selectedCommitHashes = hash ? [hash] : [];
    this.anchorHash = hash;
    this.comparing = false;
    this.compareRef1 = null;
    this.compareRef2 = null;
    if (hash) {
      this.showBottomPanel = true;
    }
  }

  // Plain click: single selection with toggle-off when re-clicking the sole selection.
  selectSingle(hash: string) {
    const toggleOff = this.selectedCommitHash === hash && this.selectedCommitHashes.length === 1;
    this.selectCommit(toggleOff ? null : hash);
  }

  // Ctrl/Cmd-click: add or remove a hash from the multi-selection.
  toggleHash(hash: string) {
    this.comparing = false;
    this.compareRef1 = null;
    this.compareRef2 = null;
    const arr = [...this.selectedCommitHashes];
    const i = arr.indexOf(hash);
    const removed = i >= 0;
    if (removed) arr.splice(i, 1); else arr.push(hash);
    this.selectedCommitHashes = arr;
    if (removed) {
      // Keep a valid anchor for the next Shift-click: stay if still selected,
      // else fall back to the last remaining element (or null if empty).
      if (this.anchorHash === null || !arr.includes(this.anchorHash)) {
        this.anchorHash = arr.length ? arr[arr.length - 1] : null;
      }
    } else {
      this.anchorHash = hash;
    }
    // In armed multi-select mode, selectedCommitHash is always null.
    this.selectedCommitHash = null;
    if (arr.length) this.showBottomPanel = true;
  }

  // Shift-click: select the inclusive range between the anchor and `toHash`,
  // ordered by `orderedHashes` (graph display order, newest first).
  selectRange(toHash: string, orderedHashes: string[]) {
    if (!this.anchorHash) { this.toggleHash(toHash); return; }
    const a = orderedHashes.indexOf(this.anchorHash);
    const b = orderedHashes.indexOf(toHash);
    if (a < 0 || b < 0) { this.toggleHash(toHash); return; }
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    this.comparing = false;
    this.compareRef1 = null;
    this.compareRef2 = null;
    this.selectedCommitHashes = orderedHashes.slice(lo, hi + 1);
    // In armed multi-select mode, selectedCommitHash is always null.
    this.selectedCommitHash = null;
    this.showBottomPanel = true;
  }

  // Modifier-click (Ctrl/Cmd toggle or Shift range) directly on a commit.
  // The first modifier-click promotes a plain single selection into armed
  // multi-select (seeding with the previously-selected commit), then defers to
  // the same toggle/range handlers used in armed mode. For a Shift-range with
  // nothing selected yet, `fallbackAnchor` (the current branch HEAD) seeds the
  // anchor so the range runs HEAD → clicked instead of selecting one commit.
  modifierSelect(
    hash: string,
    opts: { range: boolean; orderedHashes: string[]; fallbackAnchor?: string | null },
  ) {
    if (!this.multiSelectArmed) {
      const fallback =
        opts.range && opts.fallbackAnchor && opts.orderedHashes.includes(opts.fallbackAnchor)
          ? opts.fallbackAnchor
          : null;
      const seed = this.selectedCommitHash ?? fallback;
      this.multiSelectArmed = true;
      this.selectedCommitHashes = seed ? [seed] : [];
      this.anchorHash = seed;
      this.selectedCommitHash = null;
      this.comparing = false;
      this.compareRef1 = null;
      this.compareRef2 = null;
    }
    if (opts.range) {
      this.selectRange(hash, opts.orderedHashes);
    } else {
      this.toggleHash(hash);
    }
  }

  // Esc / menu cancel: leave selection mode entirely.
  exitMultiSelect() {
    this.multiSelectArmed = false;
    this.selectedCommitHashes = [];
    this.anchorHash = null;
    this.selectedCommitHash = null;
    this.comparing = false;
    this.compareRef1 = null;
    this.compareRef2 = null;
  }

  setError(message: string | null) {
    // Clear existing timer
    if (this.errorTimer) {
      clearTimeout(this.errorTimer);
      this.errorTimer = null;
    }

    this.errorMessage = message;
    if (message) {
      this.errorTimer = setTimeout(() => {
        this.errorMessage = null;
        this.errorTimer = null;
      }, 8000);
    }
  }

  /** Back to a new store's state, for test isolation only. */
  reset(): void {
    this.setError(null);
    resetToFresh(this, new UiStore());
  }
}

export const uiStore = new UiStore();
