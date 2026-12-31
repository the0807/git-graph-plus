import { mayRunLong } from './long-running';
import { assertPlainArg } from './arg-safety';
import { isHashLike } from './commit-hash';
import { resolveFallbackEncoding } from './text-decoding';
import { currentRepoHost } from './current-host';
import type { RepoHost } from './repo-host';
import { isCredentialFailure } from './git-error-formatter';
import { GitError, GitTimeoutError, NoPushRemoteError, RefusedError, type NoPushRemoteReason, type RefusalReason } from './git-error';
import type { ExecOptions, GitHost } from './git-host';
import { GitDifftool } from './git-difftool';
import { gitEnv } from './git-process';
import { GitObjects } from './git-objects';
import { GitWorktrees } from './git-worktrees';
import { GitCommits } from './git-commits';
import { GitBranches } from './git-branches';
import { BranchCleaner } from './branch-cleanup';
import { checkTagPush } from './tag-push-check';
import { TagSync } from './tag-sync';
import { GitRemotes } from './git-remotes';
import { GitCommitGraph } from './git-commit-graph';
import { GitLog, HISTORY_REFS } from './git-log';
import { HistorySearch } from './history-search';
import { FileHistory } from './file-history';
import { GitFlow } from './git-flow';
import { GitPush } from './git-push';
import { GitInteractiveRebase } from './interactive-rebase';
import { GitLfs } from './git-lfs';
import { GitBisect } from './git-bisect';
import { GitStash } from './git-stash';
import { GitOperation } from './git-operation';
import { GitSignatures } from './git-signatures';
import { GitRefs } from './git-refs';
import { GitStatus } from './git-status';
import { CommandTurns } from './command-turns';
import { NetworkTurns } from './network-turns';
import { SharedReads } from './shared-reads';
import { GitReflog } from './git-reflog';
import { GitUndo } from './git-undo';
import { ConflictPredictor, type PredictOptions } from './conflict-predictor';
import type { FlowStatus, CommitSignature, SignatureStatus, UserDetails, UserConfigScope, FlowInitOptions, FlowBranches, ConflictPrediction, ReflogEntry, OperationState, RebaseInProgress, LfsFile, LfsLock, BisectState } from './types';
import { formatWarning, logWarning } from '../utils/log';
import { GitUserConfig } from './git-user-config';
import { GitDiff } from './git-diff';
import type { LineCounts } from './line-counts';
import type { MultiCommitDiff } from './multi-commit-diff';
import { aggregateStats, periodArgs, type RepoStats, type StatsPeriod } from './git-stats';

export { GitError, GitTimeoutError, NoPushRemoteError, RefusedError };
export type { NoPushRemoteReason, RefusalReason };

export type { PushOutcome } from './git-push';

export class GitService {
  private extraEnv: Record<string, string> = {};
  // Default per-command timeout (ms). Callers can override per call via the
  // `timeout` option; this is the fallback used when they don't. Configurable
  // via the `gitGraphPlus.timeout` setting so large repos can extend it.
  private defaultTimeoutMs = 60000;
  /** Decoder label for file content that isn't valid UTF-8 (#101); null = UTF-8 only. */
  private fallbackEncoding: string | null = null;
  private warningHandler: ((message: string) => void) | null = null;
  private authRetryHandler: ((remote?: string) => Promise<boolean>) | null = null;
  private readonly sharedReads: SharedReads;
  private readonly network: NetworkTurns;

  private readonly host: GitHost;
  private readonly refs: GitRefs;
  private readonly status: GitStatus;
  private readonly difftool: GitDifftool;
  private readonly objects: GitObjects;
  private readonly worktrees: GitWorktrees;
  private readonly commitOps: GitCommits;
  private readonly branchOps: GitBranches;
  private readonly branchCleaner: BranchCleaner;
  private readonly remoteOps: GitRemotes;
  private readonly commitGraph: GitCommitGraph;
  private readonly history: GitLog;
  private readonly historySearch: HistorySearch;
  private readonly fileHistoryReader: FileHistory;
  private readonly reflog: GitReflog;
  private readonly undoer: GitUndo;
  private readonly tagSync: TagSync;
  private readonly signatures: GitSignatures;
  private readonly diffs: GitDiff;
  private readonly predictor: ConflictPredictor;
  private readonly pusher: GitPush;
  private readonly userConfig: GitUserConfig;
  private readonly interactiveRebaseRunner: GitInteractiveRebase;
  private readonly operation: GitOperation;
  private readonly stash: GitStash;
  private readonly bisect: GitBisect;
  private readonly lfs: GitLfs;
  private readonly flow: GitFlow;

  constructor(private repoPath: string, readonly repoHost: RepoHost = currentRepoHost()) {
    // What all instances share is kept per repository: a path can be on several machines.
    const repoKey = `${repoHost.id}\0${repoPath}`;
    this.sharedReads = new SharedReads(repoKey);
    this.network = new NetworkTurns(repoKey);
    const turns = new CommandTurns(repoKey);
    // Each call goes back through `this`, so a test that stubs exec (or
    // branches, ...) on this instance reaches every module.
    this.host = {
      repoPath,
      repoHost,
      fallbackEncoding: () => this.fallbackEncoding,
      exec: (...args) => this.exec(...args),
      execWithAuthRetry: (args, remote) => this.network.forUser(() => this.execWithAuthRetry(args, remote)),
      assertSafeRef: (ref, context) => this.assertSafeRef(ref, context),
      assertSafePath: (path, context) => this.assertSafePath(path, context),
      assertSafeArgPath: (path, context) => this.assertSafeArgPath(path, context),
      warn: (what, err) => this.warn(what, err),
      gitDir: () => this.gitDir(),
      longTimeoutMs: () => this.longTimeoutMs(),
      dedupe: (key, fn) => this.sharedReads.dedupe(key, fn),
      inTurn: (kind, command) => turns.run(kind, command),
      getRemoteNames: () => this.refs.getRemoteNames(),
      invalidateRemoteNames: () => this.refs.invalidateRemoteNames(),
      branches: () => this.branches(),
      stashList: () => this.stashList(),
      worktreeList: () => this.worktreeList(),
      shortHash: hash => this.shortHash(hash),
      commitParents: hash => this.commitParents(hash),
      getEmptyTreeRef: () => this.getEmptyTreeRef(),
      fileExistsAtRef: (ref, file) => this.fileExistsAtRef(ref, file),
      resolveDiffBaseRef: hash => this.resolveDiffBaseRef(hash),
      processEnv: () => gitEnv(this.extraEnv),
    };
    this.refs = new GitRefs(this.host, repoKey);
    this.status = new GitStatus(this.host);
    this.reflog = new GitReflog(this.host);
    this.signatures = new GitSignatures(this.host);
    this.diffs = new GitDiff(this.host);
    this.predictor = new ConflictPredictor(this.host);
    this.pusher = new GitPush(this.host);
    this.userConfig = new GitUserConfig(this.host);
    this.interactiveRebaseRunner = new GitInteractiveRebase(this.host);
    this.operation = new GitOperation(this.host);
    this.stash = new GitStash(this.host);
    this.bisect = new GitBisect(this.host);
    this.undoer = new GitUndo(this.host, { head: () => this.head(), operation: () => this.getOperationState(), bisect: () => this.bisectStatus() });
    this.lfs = new GitLfs(this.host);
    this.flow = new GitFlow(this.host);
    this.difftool = new GitDifftool(this.host);
    this.objects = new GitObjects(this.host);
    this.worktrees = new GitWorktrees(this.host);
    this.commitOps = new GitCommits(this.host);
    this.branchOps = new GitBranches(this.host);
    this.branchCleaner = new BranchCleaner(this.host, { defaultBranch: () => this.defaultBranch(), flowConfig: () => this.flow.config() });
    this.tagSync = new TagSync(this.host);
    this.remoteOps = new GitRemotes(this.host, this.tagSync);
    this.commitGraph = new GitCommitGraph(this.host);
    this.history = new GitLog(this.host);
    this.historySearch = new HistorySearch(this.host);
    this.fileHistoryReader = new FileHistory(this.host);
  }

  /**
   * Override the default per-command timeout (in milliseconds). Non-positive
   * or non-finite values are ignored, keeping the built-in fallback. Wired to
   * the `gitGraphPlus.timeout` setting so users with large repos can extend it.
   */
  setDefaultTimeout(ms: number): void {
    if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
      this.defaultTimeoutMs = ms;
    }
  }

  /**
   * Set the encoding used to decode file content (diff bodies, file snapshots)
   * that is not valid UTF-8, e.g. `euc-kr` for legacy Korean sources (#101).
   * Accepts VS Code `files.encoding` ids or WHATWG labels; UTF-8, blank or
   * unsupported names disable the fallback.
   */
  setFallbackEncoding(name: string | null | undefined): void {
    this.fallbackEncoding = resolveFallbackEncoding(name);
  }

  /** Register a callback for non-fatal warnings (e.g., auxiliary git command failures). */
  setWarningHandler(handler: ((message: string) => void) | null): void {
    this.warningHandler = handler;
  }

  /**
   * Register a callback invoked when a remote git command (fetch/pull/push)
   * fails for authentication reasons. The handler is expected to surface
   * VS Code's credential prompt (e.g., by routing through the built-in
   * `vscode.git` extension). Returning `true` means "auth flow ran; please
   * retry"; `false` means "no retry possible".
   */
  setAuthRetryHandler(handler: ((remote?: string) => Promise<boolean>) | null): void {
    this.authRetryHandler = handler;
  }

  /** Logs a non-fatal failure and tells the warning handler (the panel) about it. */
  private warn(what: string, err?: unknown): void {
    const message = formatWarning(what, err);
    logWarning(message);
    try { this.warningHandler?.(message); } catch { /* never let a handler break a git call */ }
  }

  /** Whether a failed command hit an HTTP(S) credential failure that VS
   *  Code's credential prompt can fix. SSH-key failures are excluded: askpass
   *  can't resolve those, so a retry would just fail again. */
  private isAuthError(err: unknown): boolean {
    return err instanceof GitError && isCredentialFailure(`${err.stderr}\n${err.message}`);
  }

  // Network operations (fetch/pull/push) and commands that change the
  // repository (mayRunLong) run on a much longer timeout than the default: a
  // first clone-sized fetch or a slow link routinely exceeds 60s, and killing
  // it with SIGTERM mid-transfer is worse than waiting.
  private static readonly NETWORK_TIMEOUT_MS = 600_000; // 10 minutes

  /** The timeout for a long command: a user-raised default if it's larger,
   *  never below the network floor. */
  private longTimeoutMs(): number {
    return Math.max(this.defaultTimeoutMs, GitService.NETWORK_TIMEOUT_MS);
  }

  /**
   * Runs a git command; on an authentication failure, asks the registered
   * auth retry handler to drive VS Code's credential prompt (same flow the
   * SCM panel uses), then retries the command once.
   */
  private async execWithAuthRetry(args: string[], remote?: string): Promise<string> {
    const timeout = this.longTimeoutMs();
    try {
      return await this.exec(args, { timeout });
    } catch (err) {
      if (!this.isAuthError(err) || !this.authRetryHandler) throw err;
      const retried = await this.authRetryHandler(remote).catch(() => false);
      if (!retried) throw err;
      return this.exec(args, { timeout });
    }
  }

  private assertSafeRef(ref: string, context: string): void {
    assertPlainArg(ref, 'ref', context, reason => new GitError(reason, null, []));
  }

  /** Reject a repo file path that escapes the repo (absolute, parent
   * traversal). A leading `-` is allowed: every caller passes the path after
   * `--`, as `:(literal)`, or inside `ref:path`, so git can't read it as an
   * option, and `-config.yml` is an ordinary file to diff, stage or restore. */
  private assertSafePath(filePath: string, context: string): void {
    if (typeof filePath !== 'string' || filePath.length === 0) {
      throw new GitError(`Invalid path for ${context}`, null, []);
    }
    // Reject absolute paths (POSIX `/...` and Windows `C:\...` / `C:/...`) and
    // any `..` traversal so a path can't escape the repo root.
    if (filePath.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(filePath) || filePath.split(/[\\/]/).includes('..')) {
      throw new GitError(`Unsafe path for ${context}: ${filePath}`, null, []);
    }
  }

  /** Reject a filesystem path (a worktree location) git could read as an option. */
  private assertSafeArgPath(p: string, context: string): void {
    assertPlainArg(p, 'path', context, reason => new GitError(reason, null, []));
  }

  setExtraEnv(env: Record<string, string>): void {
    this.extraEnv = env;
  }

  get rootPath(): string { return this.repoPath; }

  /**
   * The real gitdir. In a submodule or linked worktree `.git` is a file
   * pointing at it, so build gitdir paths from here, not by joining `'.git'`.
   */
  private async gitDir(): Promise<string> {
    return (await this.repoHost.gitDirs(this.repoPath)).gitDir;
  }

  // --- Running git ---

  /** Run one git command in the repo; see {@link ExecOptions}. */
  private exec(args: string[], options?: ExecOptions): Promise<string> {
    const { timeout, ...rest } = options ?? {};
    return this.repoHost.runGit(args, {
      ...rest,
      cwd: this.repoPath,
      extraEnv: this.extraEnv,
      timeoutMs: timeout ?? (mayRunLong(args) ? this.longTimeoutMs() : this.defaultTimeoutMs),
      fallbackEncoding: this.fallbackEncoding,
    });
  }

  // --- Refs, remotes and stashes (see GitRefs) ---
  existingRefs(...args: Parameters<GitRefs['existingRefs']>): ReturnType<GitRefs['existingRefs']> { return this.refs.existingRefs(...args); }
  commitHashes(...args: Parameters<GitRefs['commitHashes']>): ReturnType<GitRefs['commitHashes']> { return this.refs.commitHashes(...args); }
  branches(...args: Parameters<GitRefs['branches']>): ReturnType<GitRefs['branches']> { return this.refs.branches(...args); }
  head(...args: Parameters<GitRefs['head']>): ReturnType<GitRefs['head']> { return this.refs.head(...args); }
  defaultBranch(...args: Parameters<GitRefs['defaultBranch']>): ReturnType<GitRefs['defaultBranch']> { return this.refs.defaultBranch(...args); }
  tags(...args: Parameters<GitRefs['tags']>): ReturnType<GitRefs['tags']> { return this.refs.tags(...args); }
  preferredRemote(): Promise<string | null> { return this.refs.preferredRemote(); }
  remotes(...args: Parameters<GitRefs['remotes']>): ReturnType<GitRefs['remotes']> { return this.refs.remotes(...args); }
  stashList(...args: Parameters<GitRefs['stashList']>): ReturnType<GitRefs['stashList']> { return this.refs.stashList(...args); }

  // --- Working tree (see GitStatus) ---
  ignoredPaths(...args: Parameters<GitStatus['ignoredPaths']>): ReturnType<GitStatus['ignoredPaths']> { return this.status.ignoredPaths(...args); }
  isDirty(...args: Parameters<GitStatus['isDirty']>): ReturnType<GitStatus['isDirty']> { return this.status.isDirty(...args); }
  getUncommittedDiff(...args: Parameters<GitStatus['uncommitted']>): ReturnType<GitStatus['uncommitted']> { return this.status.uncommitted(...args); }
  uncommittedChanges(...args: Parameters<GitStatus['uncommittedChanges']>): ReturnType<GitStatus['uncommittedChanges']> { return this.status.uncommittedChanges(...args); }
  /** Before a refresh: what was read by now, or is being read, may be outdated (see SharedReads). */
  invalidateReads(): void {
    this.sharedReads.invalidate();
    this.commitOps.forgetParents();
  }

  // --- Statistics and hash abbreviation ---

  /** Commits per author and per author-local weekday/hour, from one walk of
   *  all refs. Merges are left out (`git shortlog` would count them), as
   *  contributor counts usually do: a merge rarely carries work of its own. */
  async stats(period: StatsPeriod = 'all'): Promise<RepoStats> {
    return aggregateStats(await this.exec(['log', ...HISTORY_REFS, '--no-merges', ...periodArgs(period), '--format=%aN%x00%aE%x00%aI', '--']));
  }

  /**
   * `hash` shortened the way git abbreviates it (`%h`, `rev-parse --short`):
   * `core.abbrev`, or by default a length that grows with the repository,
   * and longer still for this hash if a shorter prefix is ambiguous. Falls
   * back to git's default of 7 when git can't tell (an unknown object).
   */
  async shortHash(hash: string): Promise<string> {
    if (isHashLike(hash, 4)) {
      try {
        const out = (await this.exec(['rev-parse', '--short', hash])).trim();
        if (out && hash.toLowerCase().startsWith(out.toLowerCase())) return out;
      } catch {
        // Not an object in this repo: the plain prefix is the best we have.
      }
    }
    return hash.slice(0, 7);
  }

  // --- Log (see GitLog) ---
  log(...args: Parameters<GitLog['log']>): ReturnType<GitLog['log']> { return this.history.log(...args); }
  uncommittedRow(...args: Parameters<GitLog['uncommittedRow']>): ReturnType<GitLog['uncommittedRow']> { return this.history.uncommittedRow(...args); }
  logPinnedCommit(...args: Parameters<GitLog['logPinnedCommit']>): ReturnType<GitLog['logPinnedCommit']> { return this.history.logPinnedCommit(...args); }
  logPosition(...args: Parameters<GitLog['logPosition']>): ReturnType<GitLog['logPosition']> { return this.history.logPosition(...args); }
  commitRange(...args: Parameters<GitLog['commitRange']>): ReturnType<GitLog['commitRange']> { return this.history.commitRange(...args); }
  getRebaseCommits(...args: Parameters<GitLog['getRebaseCommits']>): ReturnType<GitLog['getRebaseCommits']> { return this.history.getRebaseCommits(...args); }
  searchByHash(...args: Parameters<GitLog['searchByHash']>): ReturnType<GitLog['searchByHash']> { return this.history.searchByHash(...args); }
  /** Search the whole history (see HistorySearch). */
  searchSubjects(...args: Parameters<HistorySearch['subjects']>): ReturnType<HistorySearch['subjects']> { return this.historySearch.subjects(...args); }
  searchHistory(...args: Parameters<HistorySearch['search']>): ReturnType<HistorySearch['search']> { return this.historySearch.search(...args); }
  /** The commits that changed a file (see FileHistory). */
  fileHistory(...args: Parameters<FileHistory['read']>): ReturnType<FileHistory['read']> { return this.fileHistoryReader.read(...args); }

  // --- Commit-graph file (see GitCommitGraph) ---
  ensureCommitGraph(...args: Parameters<GitCommitGraph['ensureCommitGraph']>): ReturnType<GitCommitGraph['ensureCommitGraph']> { return this.commitGraph.ensureCommitGraph(...args); }

  // --- Reflog (see GitReflog) ---
  getReflog(limit?: number, ref?: string): Promise<{ entries: ReflogEntry[]; hasMore: boolean }> { return this.reflog.read(limit, ref); }

  // --- Undoing the last action (see GitUndo) ---
  undoPlan(): ReturnType<GitUndo['plan']> { return this.undoer.plan(); }
  undo(...args: Parameters<GitUndo['run']>): ReturnType<GitUndo['run']> { return this.undoer.run(...args); }

  // --- Signatures (see GitSignatures) ---
  getCommitSignature(hash: string): Promise<CommitSignature> { return this.signatures.ofCommit(hash); }
  getSignatureStatuses(hashes: string[]): Promise<Record<string, SignatureStatus>> { return this.signatures.statuses(hashes); }

  // --- Diff (see GitDiff) ---
  diffCommits(...args: Parameters<GitDiff['diffCommits']>): ReturnType<GitDiff['diffCommits']> { return this.diffs.diffCommits(...args); }
  diffFiles(...args: Parameters<GitDiff['diffFiles']>): ReturnType<GitDiff['diffFiles']> { return this.diffs.diffFiles(...args); }
  showCommitFiles(...args: Parameters<GitDiff['showCommitFiles']>): ReturnType<GitDiff['showCommitFiles']> { return this.diffs.showCommitFiles(...args); }
  commitLines(...args: Parameters<LineCounts['commitLines']>): ReturnType<LineCounts['commitLines']> { return this.diffs.lines.commitLines(...args); }
  comparedLines(...args: Parameters<LineCounts['comparedLines']>): ReturnType<LineCounts['comparedLines']> { return this.diffs.lines.comparedLines(...args); }
  uncommittedLines(...args: Parameters<LineCounts['uncommittedLines']>): ReturnType<LineCounts['uncommittedLines']> { return this.diffs.lines.uncommittedLines(...args); }
  getStashDiffEntries(...args: Parameters<GitDiff['getStashDiffEntries']>): ReturnType<GitDiff['getStashDiffEntries']> { return this.diffs.getStashDiffEntries(...args); }
  showCommitDiff(...args: Parameters<GitDiff['showCommitDiff']>): ReturnType<GitDiff['showCommitDiff']> { return this.diffs.showCommitDiff(...args); }
  reverseCommitChanges(...args: Parameters<GitDiff['reverseCommitChanges']>): ReturnType<GitDiff['reverseCommitChanges']> { return this.diffs.reverseCommitChanges(...args); }
  multiCommitFiles(...args: Parameters<MultiCommitDiff['multiCommitFiles']>): ReturnType<MultiCommitDiff['multiCommitFiles']> { return this.diffs.multi.multiCommitFiles(...args); }
  multiCommitLines(...args: Parameters<MultiCommitDiff['multiCommitLines']>): ReturnType<MultiCommitDiff['multiCommitLines']> { return this.diffs.multi.multiCommitLines(...args); }
  multiCommitFileSections(...args: Parameters<MultiCommitDiff['multiCommitFileSections']>): ReturnType<MultiCommitDiff['multiCommitFileSections']> { return this.diffs.multi.multiCommitFileSections(...args); }
  diffCommitToWorking(...args: Parameters<GitDiff['diffCommitToWorking']>): ReturnType<GitDiff['diffCommitToWorking']> { return this.diffs.diffCommitToWorking(...args); }
  uncommittedFileDiff(...args: Parameters<GitDiff['uncommittedFileDiff']>): ReturnType<GitDiff['uncommittedFileDiff']> { return this.diffs.uncommittedFileDiff(...args); }

  // --- Objects at refs (see GitObjects) ---
  indexTreeOf(...args: Parameters<GitObjects['indexTreeOf']>): ReturnType<GitObjects['indexTreeOf']> { return this.objects.indexTreeOf(...args); }
  resolveDiffBaseRef(...args: Parameters<GitObjects['resolveDiffBaseRef']>): ReturnType<GitObjects['resolveDiffBaseRef']> { return this.objects.resolveDiffBaseRef(...args); }
  getEmptyTreeRef(...args: Parameters<GitObjects['getEmptyTreeRef']>): ReturnType<GitObjects['getEmptyTreeRef']> { return this.objects.getEmptyTreeRef(...args); }
  fileExistsAtRef(...args: Parameters<GitObjects['fileExistsAtRef']>): ReturnType<GitObjects['fileExistsAtRef']> { return this.objects.fileExistsAtRef(...args); }
  getImageBase64(...args: Parameters<GitObjects['getImageBase64']>): ReturnType<GitObjects['getImageBase64']> { return this.objects.getImageBase64(...args); }

  // --- External diff tool (see GitDifftool) ---
  openExternalDiff(...args: Parameters<GitDifftool['openExternalDiff']>): ReturnType<GitDifftool['openExternalDiff']> { return this.difftool.openExternalDiff(...args); }

  // --- Branches and tags (see GitBranches) ---
  checkout(...args: Parameters<GitBranches['checkout']>): ReturnType<GitBranches['checkout']> { return this.branchOps.checkout(...args); }
  isRemoteBranch(...args: Parameters<GitBranches['isRemoteBranch']>): ReturnType<GitBranches['isRemoteBranch']> { return this.branchOps.isRemoteBranch(...args); }
  createBranch(...args: Parameters<GitBranches['createBranch']>): ReturnType<GitBranches['createBranch']> { return this.branchOps.createBranch(...args); }
  createAndCheckoutBranch(...args: Parameters<GitBranches['createAndCheckoutBranch']>): ReturnType<GitBranches['createAndCheckoutBranch']> { return this.branchOps.createAndCheckoutBranch(...args); }
  assertBranchMerged(...args: Parameters<GitBranches['assertBranchMerged']>): ReturnType<GitBranches['assertBranchMerged']> { return this.branchOps.assertBranchMerged(...args); }
  deleteBranch(...args: Parameters<GitBranches['deleteBranch']>): ReturnType<GitBranches['deleteBranch']> { return this.branchOps.deleteBranch(...args); }
  renameBranch(...args: Parameters<GitBranches['renameBranch']>): ReturnType<GitBranches['renameBranch']> { return this.branchOps.renameBranch(...args); }
  squashMergeMessage(...args: Parameters<GitBranches['squashMergeMessage']>): ReturnType<GitBranches['squashMergeMessage']> { return this.branchOps.squashMergeMessage(...args); }
  noFfMergeMessage(...args: Parameters<GitBranches['noFfMergeMessage']>): ReturnType<GitBranches['noFfMergeMessage']> { return this.branchOps.noFfMergeMessage(...args); }
  merge(...args: Parameters<GitBranches['merge']>): ReturnType<GitBranches['merge']> { return this.branchOps.merge(...args); }
  fastForwardRef(...args: Parameters<GitBranches['fastForwardRef']>): ReturnType<GitBranches['fastForwardRef']> { return this.branchOps.fastForwardRef(...args); }
  rebase(...args: Parameters<GitBranches['rebase']>): ReturnType<GitBranches['rebase']> { return this.branchOps.rebase(...args); }
  createTag(...args: Parameters<GitBranches['createTag']>): ReturnType<GitBranches['createTag']> { return this.branchOps.createTag(...args); }
  deleteTag(...args: Parameters<GitBranches['deleteTag']>): ReturnType<GitBranches['deleteTag']> { return this.branchOps.deleteTag(...args); }

  // --- Branches no longer needed (see BranchCleaner) ---
  longLivedBranches(): ReturnType<BranchCleaner['longLived']> { return this.branchCleaner.longLived(); }
  branchCleanup(): ReturnType<BranchCleaner['list']> { return this.branchCleaner.list(); }
  deleteBranches(...args: Parameters<BranchCleaner['delete']>): ReturnType<BranchCleaner['delete']> { return this.branchCleaner.delete(...args); }

  // --- Commits (see GitCommits) ---
  cherryPick(...args: Parameters<GitCommits['cherryPick']>): ReturnType<GitCommits['cherryPick']> { return this.commitOps.cherryPick(...args); }
  revert(...args: Parameters<GitCommits['revert']>): ReturnType<GitCommits['revert']> { return this.commitOps.revert(...args); }
  commitFixup(...args: Parameters<GitCommits['commitFixup']>): ReturnType<GitCommits['commitFixup']> { return this.commitOps.commitFixup(...args); }
  commitSquash(...args: Parameters<GitCommits['commitSquash']>): ReturnType<GitCommits['commitSquash']> { return this.commitOps.commitSquash(...args); }
  commitAmendFixup(...args: Parameters<GitCommits['commitAmendFixup']>): ReturnType<GitCommits['commitAmendFixup']> { return this.commitOps.commitAmendFixup(...args); }
  amendCommit(...args: Parameters<GitCommits['amendCommit']>): ReturnType<GitCommits['amendCommit']> { return this.commitOps.amendCommit(...args); }
  resetImpact(...args: Parameters<GitCommits['resetImpact']>): ReturnType<GitCommits['resetImpact']> { return this.commitOps.resetImpact(...args); }
  reset(...args: Parameters<GitCommits['reset']>): ReturnType<GitCommits['reset']> { return this.commitOps.reset(...args); }
  stageFile(...args: Parameters<GitCommits['stageFile']>): ReturnType<GitCommits['stageFile']> { return this.commitOps.stageFile(...args); }
  formatPatch(...args: Parameters<GitCommits['formatPatch']>): ReturnType<GitCommits['formatPatch']> { return this.commitOps.formatPatch(...args); }
  private commitParents(...args: Parameters<GitCommits['commitParents']>): ReturnType<GitCommits['commitParents']> { return this.commitOps.commitParents(...args); }

  // --- Operation in progress (see GitOperation) ---
  getConflictFiles(): Promise<string[]> { return this.operation.conflictFiles(); }
  getOperationState(): Promise<OperationState> { return this.operation.state(); }
  rebaseInProgress(): Promise<RebaseInProgress | null> { return this.operation.rebase(); }
  continueOperation(): Promise<void> { return this.operation.continue(); }
  abortOperation(): Promise<void> { return this.operation.abort(); }

  // --- Interactive rebase (see GitInteractiveRebase) ---
  /** A null `base` rebases from the root commit; `autostash` stashes tracked
   *  local changes first and reapplies them after (#131). */
  interactiveRebase(...args: Parameters<GitInteractiveRebase['run']>): ReturnType<GitInteractiveRebase['run']> { return this.interactiveRebaseRunner.run(...args); }

  // --- Stash (see GitStash) ---
  stashSave(...args: Parameters<GitStash['save']>): ReturnType<GitStash['save']> { return this.stash.save(...args); }
  /** The commit at stash@{0}, or null without stashes. */
  stashTop(): Promise<string | null> { return this.stash.top(); }
  stashBranch(name: string, hash: string): Promise<void> { return this.stash.branch(name, hash); }
  stashApply(hash: string): Promise<void> { return this.stash.apply(hash); }
  stashPop(hash: string): Promise<void> { return this.stash.pop(hash); }
  stashDrop(hash: string): Promise<void> { return this.stash.drop(hash); }
  stashRestoreFiles(hash: string, paths: string[]): Promise<void> { return this.stash.restoreFiles(hash, paths); }

  // --- Remotes (see GitRemotes) ---
  fetch(...args: Parameters<GitRemotes['fetch']>): ReturnType<GitRemotes['fetch']> { return this.remoteOps.fetch(...args); }
  /** See GitRemotes.fetchQuietly. False when it was left out, as the user is
   *  fetching, pulling or pushing. */
  fetchInBackground(from: 'default' | 'all'): Promise<boolean> { return this.network.inBackground(() => this.remoteOps.fetchQuietly(from)); }
  tagClashes(...args: Parameters<TagSync['clashes']>): ReturnType<TagSync['clashes']> { return this.tagSync.clashes(...args); }
  tagsOnRemotes(...args: Parameters<TagSync['onRemotes']>): ReturnType<TagSync['onRemotes']> { return this.tagSync.onRemotes(...args); }
  tagPushCheck(commit: string, remotes: readonly string[]): ReturnType<typeof checkTagPush> { return checkTagPush(this.host, commit, remotes); }
  replaceTags(...args: Parameters<TagSync['replace']>): ReturnType<TagSync['replace']> { return this.tagSync.replace(...args); }
  /** Run a command of the user's in another worktree, which fetches into the
   *  same refs, apart from this one's background fetch. */
  usingNetwork<T>(run: () => Promise<T>): Promise<T> { return this.network.forUser(run); }
  pull(...args: Parameters<GitRemotes['pull']>): ReturnType<GitRemotes['pull']> { return this.remoteOps.pull(...args); }
  addRemote(...args: Parameters<GitRemotes['addRemote']>): ReturnType<GitRemotes['addRemote']> { return this.remoteOps.addRemote(...args); }
  getRemoteUrl(...args: Parameters<GitRemotes['getRemoteUrl']>): ReturnType<GitRemotes['getRemoteUrl']> { return this.remoteOps.getRemoteUrl(...args); }
  getRemoteWebSourceUrl(...args: Parameters<GitRemotes['getRemoteWebSourceUrl']>): ReturnType<GitRemotes['getRemoteWebSourceUrl']> { return this.remoteOps.getRemoteWebSourceUrl(...args); }
  savedLogin(...args: Parameters<GitRemotes['savedLogin']>): ReturnType<GitRemotes['savedLogin']> { return this.remoteOps.savedLogin(...args); }
  removeRemote(...args: Parameters<GitRemotes['removeRemote']>): ReturnType<GitRemotes['removeRemote']> { return this.remoteOps.removeRemote(...args); }
  setRemoteUrl(...args: Parameters<GitRemotes['setRemoteUrl']>): ReturnType<GitRemotes['setRemoteUrl']> { return this.remoteOps.setRemoteUrl(...args); }
  setUpstream(...args: Parameters<GitRemotes['setUpstream']>): ReturnType<GitRemotes['setUpstream']> { return this.remoteOps.setUpstream(...args); }

  // --- Push, remote tags and remote branch deletes (see GitPush) ---
  push(...args: Parameters<GitPush['push']>): ReturnType<GitPush['push']> { return this.pusher.push(...args); }
  pushCurrentBranch(...args: Parameters<GitPush['pushCurrentBranch']>): ReturnType<GitPush['pushCurrentBranch']> { return this.pusher.pushCurrentBranch(...args); }
  pushBranch(...args: Parameters<GitPush['pushBranch']>): ReturnType<GitPush['pushBranch']> { return this.pusher.pushBranch(...args); }
  pushCommit(...args: Parameters<GitPush['pushCommit']>): ReturnType<GitPush['pushCommit']> { return this.pusher.pushCommit(...args); }
  publishBranch(...args: Parameters<GitPush['publishBranch']>): ReturnType<GitPush['publishBranch']> { return this.pusher.publishBranch(...args); }
  pushTag(name: string, remote?: string): Promise<string> { return this.pusher.pushTag(name, remote); }
  pushTagToAllRemotes(name: string): Promise<void> { return this.pusher.pushTagToAllRemotes(name); }
  pushAllTags(remote?: string): Promise<string> { return this.pusher.pushAllTags(remote); }
  deleteRemoteBranch(name: string, remote?: string): Promise<string> { return this.pusher.deleteRemoteBranch(name, remote); }
  deleteRemoteTag(...args: Parameters<GitPush['deleteRemoteTag']>): ReturnType<GitPush['deleteRemoteTag']> { return this.pusher.deleteRemoteTag(...args); }
  deleteTagFromAllRemotes(name: string): Promise<void> { return this.pusher.deleteTagFromAllRemotes(name); }

  // --- Conflict prediction (see ConflictPredictor) ---
  predictConflicts(ours: string, theirs: string, mergeBase?: string): Promise<ConflictPrediction> {
    return this.predictor.predictMerge(ours, theirs, mergeBase);
  }
  predictRebaseConflicts(branch: string, onto: string, options?: PredictOptions): Promise<ConflictPrediction> {
    return this.predictor.predictRebase(branch, onto, options);
  }
  predictCherryPickConflicts(commits: string[], options?: PredictOptions): Promise<ConflictPrediction> {
    return this.predictor.predictCherryPick(commits, options);
  }

  // --- Bisect (see GitBisect) ---
  bisectStart(bad?: string, good?: string): Promise<void> { return this.bisect.start(bad, good); }
  bisectGood(ref?: string): Promise<void> { return this.bisect.mark('good', ref); }
  bisectBad(ref?: string): Promise<void> { return this.bisect.mark('bad', ref); }
  bisectSkip(ref?: string): Promise<void> { return this.bisect.skip(ref); }
  bisectReset(): Promise<void> { return this.bisect.reset(); }
  bisectStatus(): Promise<BisectState | null> { return this.bisect.status(); }

  // --- Worktrees (see GitWorktrees) ---
  worktreeList(...args: Parameters<GitWorktrees['worktreeList']>): ReturnType<GitWorktrees['worktreeList']> { return this.worktrees.worktreeList(...args); }
  worktreeAdd(...args: Parameters<GitWorktrees['worktreeAdd']>): ReturnType<GitWorktrees['worktreeAdd']> { return this.worktrees.worktreeAdd(...args); }
  worktreeRemove(...args: Parameters<GitWorktrees['worktreeRemove']>): ReturnType<GitWorktrees['worktreeRemove']> { return this.worktrees.worktreeRemove(...args); }
  worktreePrune(...args: Parameters<GitWorktrees['worktreePrune']>): ReturnType<GitWorktrees['worktreePrune']> { return this.worktrees.worktreePrune(...args); }

  // --- Git LFS (see GitLfs) ---
  lfsLsFiles(): Promise<LfsFile[]> { return this.lfs.lsFiles(); }
  lfsLock(file: string): Promise<string> { return this.lfs.lock(file); }
  lfsUnlock(file: string, force?: boolean): Promise<string> { return this.lfs.unlock(file, force); }
  resetLfsLocksBackoff(): void { this.lfs.resetLocksBackoff(); }
  lfsLocks(): Promise<LfsLock[]> { return this.lfs.locks(); }

  // --- Git Flow (see GitFlow) ---
  flowInit(options: FlowInitOptions): Promise<string> { return this.flow.init(options); }
  /** Start a flow branch: a feature name, or a release/hotfix version. */
  flowStart(type: string, name: string): Promise<string> { return this.flow.start(type, name); }
  flowFinish(type: string, name: string): Promise<string> { return this.flow.finish(type, name); }
  getFlowBranches(): Promise<FlowBranches> { return this.flow.branches(); }
  flowStatus(): Promise<FlowStatus> { return this.flow.status(); }

  // --- User identity (see GitUserConfig) ---
  getUserDetails(): Promise<UserDetails> { return this.userConfig.details(); }
  setUserIdentity(scope: UserConfigScope, name: string, email: string): Promise<void> { return this.userConfig.setIdentity(scope, name, email); }
  unsetUserIdentity(scope: UserConfigScope): Promise<void> { return this.userConfig.unsetIdentity(scope); }
}
