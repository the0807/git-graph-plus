import type { GitService } from '../git/git-service';
import { windowLog } from '../git/log-window';
import { moveHead } from '../git/move-head';
import { changedWorktreeRows } from '../git/worktree-rows';
import type { BranchInfo, Commit, CommitGraphData } from '../git/types';
import { logWarning } from '../utils/log';
import type { ExtensionMessage } from '../utils/message-bus';
import { buildLogPayload, unhideCommit, type GraphView, type LayoutCache, type RawLog } from './log-payload';
import { graphLogOptions } from './log-options';
import type { PanelSequences } from './panel-sequences';

/** The graph's filters and view state (#95), kept for the session for the next panel. */
export interface SavedGraph {
  remoteFilter?: string[];
  branchFilter?: string[];
  simplify: boolean;
  collapsedMerges: string[];
}

/** How far down the graph is loaded to show one commit. Beyond that every
 *  refresh would read and draw too much, so the commit's own history is shown. */
const REVEAL_LIMIT = 10_000;
/** The commits loaded below one that the graph was loaded for. */
const REVEAL_MARGIN = 50;

export interface GraphLogHost {
  readonly gitService: GitService;
  readonly sequences: Pick<PanelSequences, 'log'>;
  /** What the previous panel left. */
  readonly saved: SavedGraph;
  /** The branches pinned to the left in this repository, as full refs. */
  readonly pinnedBranches: readonly string[];
  post(msg: ExtensionMessage): void;
  makeBranchColorResolver(): (name: string) => string | undefined;
}

/** The log the graph shows: its window, filters and view state, and the last one loaded. */
export class GraphLog {
  /** The loaded window size; 0 until the first getLog sets it, so an
   *  earlier refresh loads `initialCommitCount` commits. */
  limit = 0;
  remoteFilter: string[] | undefined = undefined;
  branchFilter: string[] | undefined = undefined;
  /** Until the first getLog says which filters and window the graph has. */
  unloaded = true;
  private restored = false;
  /** The webview waits for the log it asked for. */
  private awaited = false;
  /** The ticket of the last log read that is still running. */
  private reading: number | null = null;
  simplify = false;
  collapsedMerges = new Set<string>();
  /** Last normal (unpinned) log, so view toggles re-render without git log. */
  rawLog: RawLog | null = null;
  /** The uncommitted changes of other worktrees, shown among its commits. */
  private worktreeRows: readonly Commit[] = [];
  /** Layout of the unfiltered rawLog, reused when every view filter is off. */
  private layout: LayoutCache | null = null;

  constructor(private readonly host: GraphLogHost) {}

  /** Start over for another repository. */
  reset(): void {
    this.unloaded = true;
    this.awaited = false;
    // The old repo's "Load more" window says nothing about the new one.
    this.limit = 0;
    this.remoteFilter = undefined;
    this.branchFilter = undefined;
    // Collapsed merges are hashes of the old repo; Simplify is a view mode and stays.
    this.collapsedMerges.clear();
    this.rawLog = null;
    this.layout = null;
    this.worktreeRows = [];
  }

  /** The webview asked for a log, and shows that it is loading until one comes. */
  await(): void {
    this.awaited = true;
  }

  /** The webview got a log, or was told that it failed. */
  answered(): void {
    this.awaited = false;
  }

  /** The webview waits for a log that no read will bring: what replaced its request came to nothing. */
  get unanswered(): boolean {
    return this.awaited && !(this.reading !== null && this.host.sequences.log.isCurrent(this.reading));
  }

  /** The filters and view state, for the next panel. */
  save(): SavedGraph {
    return {
      remoteFilter: this.remoteFilter, branchFilter: this.branchFilter,
      simplify: this.simplify, collapsedMerges: [...this.collapsedMerges],
    };
  }

  /** Take over the view state the previous panel left, once. */
  restoreView(): void {
    if (this.restored) return;
    this.restored = true;
    this.simplify = this.host.saved.simplify;
    this.collapsedMerges = new Set(this.host.saved.collapsedMerges);
  }

  /**
   * The filters a log loads with. Until the first getLog establishes this
   * session's filters, the ones a previous panel saved stand in for any the
   * request leaves unset: the first getLog applies them, and a refresh before
   * it (file watcher, repo auto-switch, config change) must too, or it shows
   * the whole unfiltered graph for a moment before the filtered one.
   */
  filters(remote: string[] | undefined, branches: string[] | undefined): { remote: string[] | undefined; branches: string[] | undefined } {
    if (!this.unloaded) return { remote, branches };
    return { remote: remote ?? this.host.saved.remoteFilter, branches: branches ?? this.host.saved.branchFilter };
  }

  /**
   * The branch filter with branches that no longer exist (deleted or renamed
   * since it was chosen) dropped, so `git log` doesn't fail on them and leave
   * the graph stuck; undefined once none is left. The pruned filter replaces
   * the stored one it came from.
   */
  private async resolveBranchFilter(filter: string[] | undefined): Promise<string[] | undefined> {
    if (!filter || filter.length === 0) return filter;
    // If the check itself fails, keep the filter: the log reports the real error.
    const existing = await this.host.gitService.existingRefs(filter).catch(() => filter);
    if (existing.length === filter.length) return filter;
    const resolved = existing.length > 0 ? existing : undefined;
    if (this.branchFilter === filter) this.branchFilter = resolved;
    if (this.host.saved.branchFilter === filter) this.host.saved.branchFilter = resolved;
    return resolved;
  }

  /**
   * Run the graph's `git log` for a window of `limit` commits under the given
   * filters (branches that no longer exist dropped), with `alongside` read in
   * parallel. `current` is false when a newer log request was issued
   * meanwhile: getLog, refresh and Load more share one guard, so whichever
   * was asked last wins.
   */
  async readLog<T>(
    limit: number,
    remoteFilter: string[] | undefined,
    branchFilter: string[] | undefined,
    alongside: () => Promise<T>,
  ): Promise<{ fetched: Commit[]; filter: string[] | undefined; alongside: T; current: boolean }> {
    const seq = this.host.sequences.log.issue();
    this.reading = seq;
    try {
      const filter = await this.resolveBranchFilter(branchFilter);
      const [fetched, extra] = await Promise.all([
        this.host.gitService.log(graphLogOptions(limit, remoteFilter, filter)),
        alongside(),
      ]);
      return { fetched, filter, alongside: extra, current: this.host.sequences.log.isCurrent(seq) };
    } finally {
      if (this.reading === seq) this.reading = null;
    }
  }

  /** The window that has `hash` in it, or null when the graph doesn't list it:
   *  the filters leave it out, no ref leads to it, or it is too far down. */
  async windowWith(hash: string, { remote, branches }: ReturnType<GraphLog['filters']>): Promise<number | null> {
    const position = await this.host.gitService.logPosition(hash, graphLogOptions(REVEAL_LIMIT, remote, branches)).catch((err: unknown) => {
      logWarning('finding a commit in the graph failed', err);
      return null;
    });
    return position === null ? null : Math.max(this.limit, position + 1 + REVEAL_MARGIN);
  }

  /** The logData payload for a fetched log cut to the `limit` window. */
  windowedPayload(
    fetched: Commit[],
    branches: BranchInfo[],
    remoteFilter: string[] | undefined,
    branchFilter: string[] | undefined,
    limit: number,
  ): CommitGraphData {
    const { commits, hasMore } = windowLog(fetched, limit);
    return this.payload(commits, branches, hasMore, remoteFilter, branchFilter, limit);
  }

  /**
   * Build a normal (unpinned) logData payload: remember the raw log, then apply
   * the graph view filters. Reads the view state when called, i.e. after the
   * log's await, so a response that lands after a toggle still renders with
   * the toggle applied.
   */
  payload(
    commits: Commit[],
    branches: BranchInfo[],
    hasMore: boolean,
    remoteFilter: string[] | undefined,
    branchFilter: string[] | undefined,
    limit: number,
    viewOnly = false,
  ): CommitGraphData {
    this.rawLog = { commits, branches, hasMore, remoteFilter, branchFilter, limit };
    const { payload, cache } = buildLogPayload(this.rawLog, this.view(), this.layout, this.host.makeBranchColorResolver(), viewOnly);
    this.layout = cache;
    if (!viewOnly) this.answered();
    return payload;
  }

  private view(): GraphView {
    return { collapsed: this.collapsedMerges, simplify: this.simplify, pinnedBranches: this.host.pinnedBranches, worktreeRows: this.worktreeRows };
  }

  /** Re-render the last log with the current view state (no git call). */
  postFiltered(): void {
    const raw = this.rawLog;
    if (!raw) return;
    this.host.post({
      type: 'logData',
      payload: this.payload(raw.commits, raw.branches, raw.hasMore, raw.remoteFilter, raw.branchFilter, raw.limit, true),
    });
  }

  /** Take the rows of other worktrees, for the next log that is posted. */
  setWorktreeRows(rows: readonly Commit[]): void {
    this.worktreeRows = rows;
  }

  /** Show what changed in the rows of other worktrees. */
  showWorktreeRows(rows: readonly Commit[]): void {
    const changed = changedWorktreeRows(this.worktreeRows, rows);
    this.worktreeRows = rows;
    const raw = this.rawLog;
    if (!raw) return;
    if (changed) {
      for (const row of changed) this.host.post({ type: 'uncommittedRow', payload: { row } });
      return;
    }
    const logData = this.payload(raw.commits, raw.branches, raw.hasMore, raw.remoteFilter, raw.branchFilter, raw.limit, true);
    this.host.post({ type: 'worktreeRows', payload: { logData } });
  }

  /** Show a checkout of `ref` in the loaded log at once, where that is all it
   *  takes. The refresh that follows reads the log and has the last word. */
  showCheckout(ref: string): void {
    const raw = this.rawLog;
    const moved = raw && moveHead(raw.commits, raw.branches, ref);
    if (!moved) return;
    const { commits, branches, head } = moved;
    this.host.post({
      type: 'headMoved',
      payload: { logData: this.payload(commits, branches, raw.hasMore, raw.remoteFilter, raw.branchFilter, raw.limit), branches, head },
    });
  }

  /** Expand folds (outermost first) and/or turn Simplify off until `hash` shows. */
  unhide(hash: string): void {
    if (!this.rawLog) return;
    const view = this.view();
    unhideCommit(this.rawLog.commits, view, hash);
    this.simplify = view.simplify;
  }

  /** Take the "Uncommitted changes" row of `commits`, the loaded log with that
   *  row replaced. The layout stays, as the row does. */
  replaceRow(raw: RawLog, commits: Commit[]): void {
    if (this.layout?.raw === raw.commits) this.layout = { ...this.layout, raw: commits };
    this.rawLog = { ...raw, commits };
  }
}
