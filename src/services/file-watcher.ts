import * as vscode from 'vscode';
import * as path from 'path';
import { BISECT_MARKER } from '../git/git-bisect';
import { classifyPath } from './file-watcher-helpers';
import { resolveGitDirs } from '../git/git-dirs';
import { watchBuiltinGitStatus } from './vscode-git-bridge';
import { HEAVY_DIRS } from '../utils/heavy-dirs';
import type { RepoChange } from '../git/types';

/** Change kinds suppress() drops: what the panel's own operations cause and
 *  its refresh then reads anyway. */
const ABSORBED: ReadonlySet<PendingChange> = new Set<PendingChange>(['refs', 'unknown']);

/** Pending kind for a working-tree file event; delivered as 'status' unless
 *  every such path turns out to be gitignored. */
const WORKTREE = 'worktree';

/** A change waiting out the debounce: a classified one, or a working-tree file event. */
type PendingChange = RepoChange | typeof WORKTREE;

/** More changed files than this in one batch are not checked against
 *  .gitignore: the refresh is delivered as is. */
const MAX_IGNORE_CHECK_PATHS = 500;

/** Which of the given repo-relative paths .gitignore excludes. */
export type IgnoredPathsCheck = (paths: string[]) => Promise<Set<string>>;

export class FileWatcher implements vscode.Disposable {
  private watchers: vscode.FileSystemWatcher[] = [];
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private cooldownTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly DEBOUNCE_MS = 500;
  private refreshing = false;
  private disposed = false;
  public enabled = true;
  private gitDir: string;
  private commonDir: string;
  private scmWatch: vscode.Disposable | null = null;
  private readonly ignoredPaths: IgnoredPathsCheck | null;
  /** Repo-relative ('/'-separated) paths of the pending working-tree events. */
  private pendingWorktreePaths = new Set<string>();

  /**
   * @param options.refsOnly Watch only what moves refs (no working tree, index
   *   or built-in git status). For a consumer that shows refs alone, like the
   *   sidebar: a working-tree save can't change what it shows.
   * @param options.ignoredPaths Lets a batch of working-tree events whose
   *   files are all gitignored (build output, logs) end without a refresh:
   *   they can't change `git status`.
   */
  constructor(
    private readonly repoPath: string,
    private onChange: (what: RepoChange) => void,
    options: { refsOnly?: boolean; ignoredPaths?: IgnoredPathsCheck } = {},
  ) {
    this.ignoredPaths = options.ignoredPaths ?? null;
    const resolved = resolveGitDirs(repoPath);
    this.gitDir = resolved.gitDir;
    this.commonDir = resolved.commonDir;

    // Per-worktree paths (gitDir):
    //   HEAD, index, MERGE_HEAD, REBASE_HEAD live in the per-worktree gitdir
    //   for linked worktrees, and in `.git` for regular repos (gitDir==commonDir).
    this.addWatcher(new vscode.RelativePattern(this.gitDir, 'HEAD'));
    if (!options.refsOnly) this.addWatcher(new vscode.RelativePattern(this.gitDir, 'index'));
    // The sidebar (refsOnly) shows refs alone: a merge or rebase starting or
    // ending changes nothing it shows until a ref moves.
    if (!options.refsOnly) {
      this.addWatcher(new vscode.RelativePattern(this.gitDir, 'MERGE_HEAD'));
      this.addWatcher(new vscode.RelativePattern(this.gitDir, 'REBASE_HEAD'));
      // `git bisect start` alone moves no ref.
      this.addWatcher(new vscode.RelativePattern(this.gitDir, BISECT_MARKER));
    }

    // Shared paths (commonDir):
    //   refs/, packed-refs, config, worktrees/ are shared across all worktrees
    //   so we watch them at the main gitdir.
    this.addWatcher(new vscode.RelativePattern(this.commonDir, 'refs/**'));
    this.addWatcher(new vscode.RelativePattern(this.commonDir, 'packed-refs'));
    // refs/stash is only the newest stash: dropping another one rewrites just
    // this reflog, and moves the numbers of the older ones.
    this.addWatcher(new vscode.RelativePattern(this.commonDir, 'logs/refs/stash'));
    // With the reftable backend (the default for repos created by Git 3.0) refs
    // and HEAD live in tables, and no file above changes. Every ref update
    // rewrites tables.list, so the table files themselves need no watching.
    this.addWatcher(new vscode.RelativePattern(this.commonDir, 'reftable/tables.list'));
    this.addWatcher(new vscode.RelativePattern(this.commonDir, 'config'));
    // Only the registry entries `git worktree list` reports: the admin dir
    // appearing/disappearing (gitdir), where each worktree points (HEAD), and
    // its lock state. NOT `worktrees/**` — that also matched every worktree's
    // private runtime state (index, index.lock, FETCH_HEAD, COMMIT_EDITMSG,
    // logs/**). For a linked worktree that state IS our own gitdir, so the
    // panel's own `git status` retriggered its own watcher: a refresh loop
    // that also restarted any in-flight history search. For a main repo it
    // meant every git command in a sibling worktree forced a full refresh.
    this.addWatcher(new vscode.RelativePattern(this.commonDir, 'worktrees/*/{HEAD,gitdir,locked}'));
    // Where a worktree points, in the reftable backend.
    this.addWatcher(new vscode.RelativePattern(this.commonDir, 'worktrees/*/reftable/tables.list'));

    if (options.refsOnly) return;

    // Watch working tree for file changes (exclude heavy dirs via specific patterns)
    // Using {src,lib,app,...}/** would be too restrictive, so we watch ** but filter
    this.addWatcher(new vscode.RelativePattern(repoPath, '**'), true);

    // Filesystem watchers can miss events (a burst coalesced by the OS, a
    // filter above), which left the uncommitted row stale while Source Control
    // already listed the new file. The built-in git extension's own status
    // runs are a second source: when its change list differs, refresh the
    // status too. Same debounce/suppress/enabled gating as the watchers.
    this.scmWatch = watchBuiltinGitStatus(repoPath, () => this.scheduleRefresh('status'));
  }

  private addWatcher(pattern: vscode.RelativePattern, workingTree = false): void {
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);

    const handler = (uri: vscode.Uri) => {
      if (workingTree) {
        // Skip .git and common heavy directories. Only the part inside the
        // repo counts: matching the absolute path ignored every event of a
        // repo that itself sits under e.g. `~/build/` or `~/vendor/`.
        const segments = path.relative(this.repoPath, uri.fsPath).split(path.sep);
        if (segments.some(seg => HEAVY_DIRS.has(seg))) {
          return;
        }
        // Past the cap the ignore check is skipped anyway: don't keep every
        // path of a build that writes thousands of files while events are held.
        if (this.pendingWorktreePaths.size <= MAX_IGNORE_CHECK_PATHS) this.pendingWorktreePaths.add(segments.join('/'));
      }
      const what = workingTree ? WORKTREE : this.classifyChange(uri);
      if (what === 'ignore') {
        return;
      }
      this.scheduleRefresh(what);
    };

    watcher.onDidChange(handler);
    watcher.onDidCreate(handler);
    watcher.onDidDelete(handler);
    this.watchers.push(watcher);
  }

  private classifyChange(uri: vscode.Uri): RepoChange | 'ignore' {
    return classifyPath(uri.fsPath, this.gitDir, this.commonDir);
  }

  private pendingChanges = new Set<PendingChange>();
  private pendingWhileRefreshing = false;
  /** Inside suppress(): ref and unknown changes are dropped. */
  private absorbing = false;

  private scheduleRefresh(what: PendingChange): void {
    // Guard against post-dispose calls or disabled state
    if (this.disposed || !this.enabled) {
      return;
    }

    // A ref change during suppress() was made by the operation whose refresh
    // is reading the refs now; that refresh already shows it.
    if (this.absorbing && ABSORBED.has(what)) {
      return;
    }

    // If currently in the refresh cooldown, flag for re-trigger instead of dropping
    if (this.refreshing) {
      this.pendingWhileRefreshing = true;
      this.pendingChanges.add(what);
      return;
    }

    this.pendingChanges.add(what);
    this.armDebounce();
  }

  private armDebounce(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.refreshing = true;
      const pending = this.pendingChanges;
      const worktreePaths = [...this.pendingWorktreePaths];
      this.pendingChanges = new Set();
      this.pendingWorktreePaths.clear();
      // Pick the most significant change type
      const changeType = pending.has('refs') ? 'refs'
        : pending.has('operation') ? 'operation'
        : pending.has('status') || pending.has(WORKTREE) ? 'status'
        : 'unknown';

      const onlyWorktree = pending.size === 1 && pending.has(WORKTREE);
      if (onlyWorktree && this.ignoredPaths && worktreePaths.length <= MAX_IGNORE_CHECK_PATHS) {
        // Events held meanwhile wait for the answer, like during a refresh.
        this.ignoredPaths(worktreePaths).then(
          ignored => worktreePaths.every(p => ignored.has(p)),
          () => false,
        ).then(allIgnored => {
          if (this.disposed) return;
          if (allIgnored) this.endHold();
          else this.deliver('status');
        }, () => { /* the predicates above never reject */ });
        return;
      }
      this.deliver(changeType);
    }, this.DEBOUNCE_MS);
  }

  private deliver(changeType: RepoChange): void {
    try {
      this.onChange(changeType);
    } finally {
      // Prevent re-triggering for 1 second after refresh
      this.startCooldown(1000);
    }
  }

  /** Stop holding events (no refresh ran) and pass on what came in meanwhile. */
  private endHold(): void {
    if (this.cooldownTimer) return; // a suppress() window owns the hold now
    this.refreshing = false;
    if (this.pendingWhileRefreshing) {
      this.pendingWhileRefreshing = false;
      if (this.pendingChanges.size > 0) this.armDebounce();
    }
  }

  /** Hold events for `durationMs`, then deliver what came in meanwhile once. */
  private startCooldown(durationMs: number): void {
    if (this.cooldownTimer) {
      clearTimeout(this.cooldownTimer);
    }
    this.cooldownTimer = setTimeout(() => {
      this.cooldownTimer = null;
      this.absorbing = false;
      if (this.disposed) return;
      this.endHold();
    }, durationMs);
  }

  /**
   * Call when the extension runs its own git operation and then refreshes:
   * the refresh reads the refs after the operation wrote them, so for
   * `durationMs` ref and unknown changes are absorbed (dropped), including
   * any already waiting out the debounce. Without this every operation was
   * followed by a second, identical full refresh. Working-tree, index and
   * operation-state changes are still held and delivered once afterwards:
   * they are cheap and may come from the user rather than the operation.
   */
  public suppress(durationMs = 1000): void {
    if (this.disposed) { return; }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    for (const what of ABSORBED) this.pendingChanges.delete(what);
    if (!this.pendingChanges.has(WORKTREE)) this.pendingWorktreePaths.clear();
    this.pendingWhileRefreshing = this.pendingChanges.size > 0;
    this.refreshing = true;
    this.absorbing = true;
    this.startCooldown(durationMs);
  }

  dispose(): void {
    this.disposed = true;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    if (this.cooldownTimer) {
      clearTimeout(this.cooldownTimer);
    }
    this.watchers.forEach(w => w.dispose());
    this.scmWatch?.dispose();
  }
}
