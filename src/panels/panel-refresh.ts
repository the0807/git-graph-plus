import type { GitService } from '../git/git-service';
import { swapUncommittedRow } from '../git/log-window';
import type { BranchData, BranchInfo, Commit, WorktreeInfo } from '../git/types';
import { runInBackground } from '../utils/background';
import { readInitialCommitCount } from '../utils/config';
import { logWarning } from '../utils/log';
import type { ExtensionMessage } from '../utils/message-bus';
import type { GraphLog } from './graph-log';
import { canSwapUncommittedRow } from './log-payload';
import { isNotGitRepo, reportFailedLog } from './operation-error';
import { fetchBranchData, readBisectState, shownRefs } from './ref-data';
import { RefreshQueue, type RefreshOptions, type RefreshScope } from './refresh-queue';

export interface RefreshHost {
  readonly gitService: GitService;
  readonly graph: GraphLog;
  readonly repoToken: number;
  post(msg: ExtensionMessage): void;
  /** Keep the watcher from answering what the operation just changed. */
  suppressWatcher(): void;
  /** The refs a full refresh read, for the sidebar. */
  onRefsRead(data: BranchData): void;
  /** Their changes are among the rows of the graph. */
  readonly worktreeChanges: { onWorktrees(worktrees: readonly WorktreeInfo[]): Promise<void> };
}

/** Reloads the graph and the refs, one pass at a time. */
export class PanelRefresh {
  private readonly queue = new RefreshQueue();
  /** Settles when the pass queued behind the running refresh has run. */
  private queuedPassDone: { promise: Promise<void>; resolve: () => void } | null = null;

  constructor(private readonly host: RefreshHost) {}

  /**
   * @param scope 'full' (default) reloads the graph plus all ref data
   *   (branches/tags/remotes/stashes/worktrees) and the sidebar. 'status' is a
   *   working-tree/index edit: refs are unchanged, so it reloads only the log
   *   (for the uncommitted summary row) — skipping four git spawns and the
   *   sidebar refresh — and sends a logData message that leaves branchData as-is.
   */
  async run(scope: RefreshScope = 'full', options: RefreshOptions = {}): Promise<void> {
    // Watcher events caused by the same git operation that triggered this refresh
    // would arrive ~immediately after; absorb them so they don't fire a second pass.
    // Also when this refresh only joins the queued pass: that pass reads the
    // refs after the operation wrote them. Not for a refresh the watcher
    // started: the change it saw may still be going on (a fetch writing ref
    // after ref), and the watcher holds events during its own cooldown instead.
    if (!options.fromWatcher) this.host.suppressWatcher();
    if (!this.queue.tryStart(scope, options.showHead)) {
      // Merged into the pass queued behind the running one: settle when that
      // pass has posted, so a caller's follow-up (a reveal after a repo
      // switch) sees the data it asked for, not the running pass's.
      if (!this.queuedPassDone) {
        let resolve!: () => void;
        const promise = new Promise<void>(r => { resolve = r; });
        this.queuedPassDone = { promise, resolve };
      }
      return this.queuedPassDone.promise;
    }
    const { graph } = this.host;
    const repoGeneration = this.host.repoToken;
    // Whatever this refresh reacts to may have happened while a ref read was
    // running (the sidebar's, mid-rebase): read afresh instead of joining it.
    this.host.gitService.invalidateReads();
    try {
      const refreshLimit = graph.limit || readInitialCommitCount();
      const { remote: remoteFilter, branches: branchFilter } = graph.filters(graph.remoteFilter, graph.branchFilter);

      const buildLogData = (fetched: Commit[], branches: BranchInfo[], filter: string[] | undefined) => {
        // Until the first getLog, mirror the graph view state it will restore.
        if (graph.unloaded) graph.restoreView();
        return graph.windowedPayload(fetched, branches, remoteFilter, filter, refreshLimit);
      };

      const raw = graph.rawLog;
      if (
        scope === 'status' && !graph.unloaded
        && canSwapUncommittedRow(raw, { limit: graph.limit, remoteFilter, branchFilter })
      ) {
        // Only the "Uncommitted changes" row can appear, disappear or change
        // its count: swap it into the last loaded log.
        const row = await this.host.gitService.uncommittedRow();
        // Simplify or a fold keeps the commits, in a new rawLog: take that one.
        const shown = graph.rawLog;
        if (repoGeneration !== this.host.repoToken || shown?.commits !== raw.commits) return;
        const swap = swapUncommittedRow(shown.commits, row);
        if (swap.change === 'row') {
          const { commits } = swap;
          // The row stays, so the layout does too: send just the row instead
          // of re-laying out and re-posting the whole loaded log on every save.
          graph.replaceRow(shown, commits);
          this.host.post({ type: 'uncommittedRow', payload: { row: swap.row } });
        } else if (swap.change === 'log') {
          this.host.post({
            type: 'logData',
            payload: graph.payload(swap.commits, shown.branches, shown.hasMore, shown.remoteFilter, shown.branchFilter, shown.limit),
          });
        }
      } else if (scope === 'status') {
        // branches is still needed to colour the graph, but the rest of the ref
        // data and the sidebar can't have changed from a working-tree edit.
        const read = await graph.readLog(refreshLimit, remoteFilter, branchFilter, () => this.host.gitService.branches());
        if (repoGeneration !== this.host.repoToken || !read.current) return;
        this.host.post({ type: 'logData', payload: buildLogData(read.fetched, read.alongside, read.filter) });
      } else {
        // Shares getLog's guard both ways: a Load more issued while this git log
        // runs supersedes it (otherwise the older, shorter window lands last and
        // shrinks the graph back), and this refresh supersedes an older getLog.
        const read = await graph.readLog(refreshLimit, remoteFilter, branchFilter,
          () => Promise.all([fetchBranchData(this.host.gitService), readBisectState(this.host.gitService)]));
        const [branchData, bisect] = read.alongside;
        if (repoGeneration !== this.host.repoToken) return;
        await this.host.worktreeChanges.onWorktrees(branchData.worktrees);
        if (repoGeneration !== this.host.repoToken) return;
        if (read.current) {
          // Send as single combined message to ensure atomic update
          this.host.post({
            type: 'fullRefresh',
            payload: {
              logData: buildLogData(read.fetched, branchData.branches, read.filter),
              branchData: shownRefs(branchData),
              ...(options.showHead ? { showHead: options.showHead } : {}),
            },
          });
        } else {
          // A newer getLog owns the graph; the ref data is still fresh.
          this.host.post({ type: 'branchData', payload: shownRefs(branchData) });
        }
        // A bisect started, advanced or reset in a terminal moves HEAD, which
        // lands here: keep the banner in step with the repository.
        this.host.post({ type: 'bisectState', payload: { state: bisect } });
        this.host.onRefsRead(branchData);
      }
    } catch (err) {
      logWarning('refresh failed', err);
      if (repoGeneration === this.host.repoToken && isNotGitRepo(err)) {
        try { this.host.post({ type: 'notGitRepo' }); } catch { /* panel disposed */ }
      } else if (repoGeneration === this.host.repoToken && graph.unanswered) {
        reportFailedLog(this.host, err);
      }
    } finally {
      const next = this.queue.finish();
      const waiting = this.queuedPassDone;
      this.queuedPassDone = null;
      if (next) {
        // Whatever asked for it, a queued pass absorbs nothing: an operation's
        // refresh already ran, and dropping changes here could lose a real one.
        runInBackground(
          this.run(next.scope, { fromWatcher: true, showHead: next.showHead }).finally(() => waiting?.resolve()),
          'refresh',
        );
      } else {
        waiting?.resolve();
      }
    }
  }
}
