import { spawn } from 'child_process';
import { existsSync } from 'fs';
import { readFile, writeFile, unlink, stat } from 'fs/promises';
import { join } from 'path';
import { randomUUID } from 'crypto';
import { bufferStream, BufferOverflowError } from '../utils/buffer-stream';
import { getGitBinaryPath, getGitVersion, gitVersionAtLeast, type GitVersion } from './git-binary';
import { decodeContent, resolveFallbackEncoding } from './text-decoding';
import { resolveGitDirs } from '../services/file-watcher-helpers';
import { parseRemoteHost } from './commit-link-rules';
import { isCredentialFailure } from './git-error-formatter';
import { GitError, NoPushRemoteError, type NoPushRemoteReason } from './git-error';
import { GitFlow } from './git-flow';
import { GitLfs } from './git-lfs';
import { GitBisect } from './git-bisect';
import { ConflictPredictor } from './conflict-predictor';
import { parseLog, parseStatusPorcelainZ, parseBranches, parseTags, parseRemotes, parseStashList, parseWorktreeList, mapSignatureStatus } from './git-parser';
import { markUnreachable } from './reachability';
import type { Commit, BranchInfo, TagInfo, RemoteInfo, StashEntry, LogOptions, WorktreeInfo, CommitSignature, HeadInfo, SignatureStatus, UserDetails, UserConfigScope, FlowConfig, FlowBranches, FlowType, ConflictPrediction, CommitRange } from './types';
import { formatWarning, logWarning } from '../utils/log';
import { hasControlChars } from './control-chars';
import { buildRebaseTodo, type RebaseTodoInput } from './rebase-todo';
import { GitUserConfig } from './git-user-config';
import { GitDiff } from './git-diff';
import { mapLimit } from '../utils/map-limit';
import { aggregateStats, type RepoStats } from './git-stats';

/** Default max bytes per stdout/stderr stream for a single git invocation.
 *  Picked to comfortably hold large log/diff output (e.g. `git log --all`
 *  over a 100k-commit repo with --format flags is ~tens of MB) while still
 *  preventing a pathological --no-pager binary blob from eating the whole
 *  extension host. Callers can override per-invocation via `maxBufferBytes`. */
const DEFAULT_MAX_BUFFER_BYTES = 256 * 1024 * 1024;

/** Largest image the diff view loads, from git or the working tree. */
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const IMAGE_TIMEOUT_MS = 30_000;

/** Oldest git trusted to write commit-graph files. 2.36 fixed how generation
 *  number v2 data was handled, and 2.37.2 fixed upgrading generation data from
 *  v1 to v2, which could write wrong generation numbers (and so wrong commit
 *  order) into the file. Older git is left alone. */
export const MIN_COMMIT_GRAPH_GIT: GitVersion = [2, 37, 2];

/** A commit-graph file older than this is rewritten so it covers new commits. */
export const COMMIT_GRAPH_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type CommitGraphResult =
  | 'written'
  | 'up-to-date'
  | 'old-git'
  | 'shallow'
  | 'disabled-by-config'
  | 'managed-chain'
  | 'failed';

export { GitError, NoPushRemoteError };
export type { NoPushRemoteReason };

/** A push that needs the default remote: done, or skipped and why. */
export type PushOutcome = { pushed: true } | { pushed: false; reason: NoPushRemoteReason };

export class GitService {
  private activityLog: Array<{ command: string; timestamp: string; success: boolean; duration: number }> = [];
  // `git remote` output per repo path, shared by every instance (the sidebar
  // and the panel each own one): a remote added or removed through either
  // drops the list for both. `reads` holds the call in flight.
  private static remoteNames = {
    cache: new Map<string, { names: string[]; time: number }>(),
    reads: new Map<string, Promise<string[]>>(),
  };
  private static readonly REMOTE_NAMES_TTL_MS = 30_000;
  private extraEnv: Record<string, string> = {};
  // Default per-command timeout (ms). Callers can override per call via the
  // `timeout` option; this is the fallback used when they don't. Configurable
  // via the `gitGraphPlus.timeout` setting so large repos can extend it.
  private defaultTimeoutMs = 60000;
  /** Decoder label for file content that isn't valid UTF-8 (#101); null = UTF-8 only. */
  private fallbackEncoding: string | null = null;
  private warningHandler: ((message: string) => void) | null = null;
  private authRetryHandler: ((remote?: string) => Promise<boolean>) | null = null;
  // In-flight read-only operations, keyed by repo path + op name and shared by
  // every GitService instance. The sidebar and the graph panel each own an
  // instance for the same repo and refresh together after every ref change;
  // sharing the map collapses their identical branch/tag/stash/... queries
  // onto a single git subprocess instead of one per instance.
  private static inflight = new Map<string, Promise<unknown>>();

  private dedupe<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const fullKey = `${this.repoPath}\0${key}`;
    const existing = GitService.inflight.get(fullKey) as Promise<T> | undefined;
    if (existing) return existing;
    const p = fn().finally(() => { GitService.inflight.delete(fullKey); });
    GitService.inflight.set(fullKey, p);
    return p;
  }

  constructor(private repoPath: string) {}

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

  /**
   * Runs a git command; on an authentication failure, asks the registered
   * auth retry handler to drive VS Code's credential prompt (same flow the
   * SCM panel uses), then retries the command once.
   */
  // Network operations (fetch/pull/push) run on a much longer timeout than the
  // local-command default: a first clone-sized fetch or a slow link routinely
  // exceeds 60s, and killing it with SIGTERM mid-transfer is worse than waiting.
  private static readonly NETWORK_TIMEOUT_MS = 600_000; // 10 minutes

  private async execWithAuthRetry(args: string[], remote?: string): Promise<string> {
    // Honour a user-raised default if it's larger, but never go below the
    // network floor.
    const timeout = Math.max(this.defaultTimeoutMs, GitService.NETWORK_TIMEOUT_MS);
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
    if (typeof ref !== 'string' || ref.length === 0) {
      throw new GitError(`Invalid ref for ${context}`, null, []);
    }
    if (ref.startsWith('-')) {
      throw new GitError(`Ref must not start with '-': ${ref}`, null, []);
    }
  }

  /** Reject paths that escape the repo (absolute, parent traversal) or that git
   * could misinterpret as a flag. Paired with `--` in the actual command. */
  private assertSafePath(filePath: string, context: string): void {
    if (typeof filePath !== 'string' || filePath.length === 0) {
      throw new GitError(`Invalid path for ${context}`, null, []);
    }
    if (filePath.startsWith('-')) {
      throw new GitError(`Path must not start with '-': ${filePath}`, null, []);
    }
    // Reject absolute paths (POSIX `/...` and Windows `C:\...` / `C:/...`) and
    // any `..` traversal so a path can't escape the repo root.
    if (filePath.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(filePath) || filePath.split(/[\\/]/).includes('..')) {
      throw new GitError(`Unsafe path for ${context}: ${filePath}`, null, []);
    }
  }

  /** Reject a filesystem path (a worktree location) git could read as an option. */
  private assertSafeArgPath(p: string, context: string): void {
    if (typeof p !== 'string' || p.length === 0) {
      throw new GitError(`Invalid path for ${context}`, null, []);
    }
    if (p.startsWith('-')) {
      throw new GitError(`Path must not start with '-': ${p}`, null, []);
    }
  }

  setExtraEnv(env: Record<string, string>): void {
    this.extraEnv = env;
  }

  /**
   * Environment for every git process. `GIT_OPTIONAL_LOCKS=0` stops read-only
   * commands (`git status` above all) from taking `index.lock` and rewriting
   * the index to refresh its stat cache. Without it each refresh's own
   * `git status` rewrote `.git/index`, the file watcher saw that as a new
   * working-tree change and ran a second, redundant refresh after every save,
   * and a concurrent `git` in the user's terminal could hit `index.lock exists`.
   * Commands that write the index still lock it as usual.
   */
  private spawnEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
    return {
      ...process.env,
      ...this.extraEnv,
      GIT_TERMINAL_PROMPT: '0',
      GIT_OPTIONAL_LOCKS: '0',
      LC_ALL: 'C',
      GIT_MERGE_AUTOEDIT: 'no',
      GIT_EDITOR: 'true',
      EDITOR: 'true',
      ...extra,
    };
  }

  get rootPath(): string { return this.repoPath; }

  /** Base `git log` pretty format shared by log() and logPinnedCommit() so a
   *  pinned slice parses identically to a normal log. Signature status (`%G?`)
   *  is deliberately absent: it forces GPG/SSH verification of every commit
   *  (issue #73). The graph fetches it lazily via getSignatureStatuses().
   *  Names/emails use the `.mailmap`-aware %aN/%aE/%cN/%cE, as `git log`'s
   *  own output does (log.mailmap) and as `shortlog` in the stats view does. */
  private static readonly BASE_LOG_FORMAT =
    '%x01%x02%x03%H%x00%h%x00%aN%x00%aE%x00%aI%x00%cN%x00%cE%x00%cI%x00%s%x00%P%x00%D%x00%b';

  /** Where the whole history starts: every branch, remote branch and tag,
   *  plus HEAD itself, which a detached HEAD leaves on no branch (issue #63).
   *  Not `--all`: that also walks refs/stash (each stash's WIP, index and
   *  untracked commits) and refs/notes, which aren't history. */
  private static readonly HISTORY_REFS = ['--glob=refs/heads', '--glob=refs/remotes', '--glob=refs/tags', 'HEAD'];

  // The empty tree object, keyed by the repo's hash algorithm. Used as the diff
  // base for root commits (no parent) so the diff renders the file as fully added.
  private static readonly EMPTY_TREE: Record<string, string> = {
    sha1: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
    sha256: '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321',
  };

  /**
   * Resolves the base revision a single-commit diff compares against — the
   * commit's first parent — to a full SHA. Markdown-diff tooling (mddiff and
   * similar) can't parse the `<sha>~1` shorthand and so can't tell which
   * revisions a diff compares (#51); it needs a plain object name. Root commits
   * have no parent, so we return the empty tree object instead.
   */
  async resolveDiffBaseRef(commitHash: string): Promise<string> {
    this.assertSafeRef(commitHash, 'resolveDiffBaseRef');
    try {
      const parent = (await this.exec(['rev-parse', '--verify', '--quiet', `${commitHash}~1`], { silent: true })).trim();
      if (parent) return parent;
    } catch {
      // `--quiet` exits non-zero with no output when the parent doesn't exist
      // (root commit) — fall through to the empty tree.
    }
    return this.getEmptyTreeRef();
  }

  /**
   * The empty tree object name for this repo's hash algorithm. Diffing against
   * it renders a file as fully added — the only ref the built-in git content
   * provider treats as "missing file ⇒ empty content" instead of throwing
   * `FileNotFound`. Used as the base side when opening a new file's changes in
   * the editor (a brand-new file has no HEAD/index version to diff against).
   */
  /** The empty tree for the repo's hash algorithm, read once per repo; a failed read is retried next time. */
  getEmptyTreeRef(): Promise<string> {
    this.emptyTreeRef ??= this.exec(['rev-parse', '--show-object-format'], { silent: true })
      .then(out => GitService.EMPTY_TREE[out.trim()] ?? GitService.EMPTY_TREE.sha1)
      .catch((err: unknown) => { this.emptyTreeRef = null; throw err; });
    return this.emptyTreeRef;
  }

  private emptyTreeRef: Promise<string> | null = null;

  /**
   * Hand a single file's change in a commit to git's configured external diff
   * tool (#83) - the built-in editor can't render binary files. The base is the
   * same one the built-in diff uses ({@link resolveDiffBaseRef}: first parent,
   * empty tree for a root commit).
   *
   * Resolves `false` without launching anything when no difftool is configured
   * (none of diff.tool / merge.tool / diff.guitool / merge.guitool): git would
   * otherwise guess a tool, typically a terminal one like vimdiff, which hangs
   * invisibly with no TTY in a detached, stdio-less process.
   *
   * `git difftool` opens a GUI and stays alive until the user closes it, so
   * the process is spawned detached and this method resolves `true` as soon
   * as the launch succeeds - callers must not wait for the tool to exit.
   * Spawn failures reject so the caller can report them.
   */
  async openExternalDiff(hash: string, file: string): Promise<boolean> {
    this.assertSafeRef(hash, 'openExternalDiff');
    this.assertSafePath(file, 'openExternalDiff');

    const tools = await this.getConfiguredDiffTools();
    if (!tools.tool && !tools.guiTool) return false;

    const base = await this.resolveDiffBaseRef(hash);
    this.assertSafeRef(base, 'openExternalDiff');

    // `--no-prompt` keeps git from stopping to ask before launching. Prefer the
    // GUI tool (`--gui`) when one is configured, since the process has no TTY.
    const args = ['difftool', '--no-prompt', ...(tools.guiTool ? ['--gui'] : []), base, hash, '--', file];

    const proc = spawn(getGitBinaryPath(), ['-c', 'core.quotePath=false', ...args], {
      cwd: this.repoPath,
      env: this.spawnEnv(),
      // Detach and discard stdio: neither the extension host nor VS Code's
      // shutdown may be held open by a GUI the user leaves running, and an
      // ignored stdio pipe means no data event can keep the loop alive.
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });

    await new Promise<void>((resolve, reject) => {
      proc.once('spawn', () => resolve());
      proc.once('error', (err: Error) => reject(new GitError(err.message, null, args)));
    });

    // Nothing awaits the tool after launch, but a non-zero exit (e.g. the
    // configured tool isn't installed) is worth a log line. The listener does
    // not keep the event loop alive once the child is unref'd.
    proc.once('exit', (code: number | null) => {
      if (code) this.warn(`external difftool exited with code ${code}`);
    });
    proc.unref();
    return true;
  }

  /**
   * The difftool settings `git difftool` falls back through: diff.tool then
   * merge.tool, and diff.guitool then merge.guitool for `--gui`.
   */
  private async getConfiguredDiffTools(): Promise<{ tool: string | null; guiTool: string | null }> {
    const get = async (key: string): Promise<string | null> => {
      try {
        const v = (await this.exec(['config', '--get', key], { silent: true })).trim();
        return v || null;
      } catch {
        return null; // exit 1: key not set
      }
    };
    const [diffTool, mergeTool, diffGui, mergeGui] = await Promise.all([
      get('diff.tool'), get('merge.tool'), get('diff.guitool'), get('merge.guitool'),
    ]);
    return { tool: diffTool ?? mergeTool, guiTool: diffGui ?? mergeGui };
  }

  /**
   * Whether `file` exists at `ref` (`ref === ''` checks the index, `:<path>`).
   * Used to pick a diff side's base: a file that's absent at a ref — added or
   * deleted across the diff — must fall back to the empty tree, the only ref
   * the built-in git content provider renders as empty content instead of
   * throwing `FileNotFound` (which surfaces as "cannot open editor, file not
   * found").
   */
  async fileExistsAtRef(ref: string, file: string): Promise<boolean> {
    if (ref !== '') this.assertSafeRef(ref, 'fileExistsAtRef');
    this.assertSafePath(file, 'fileExistsAtRef');
    try {
      await this.exec(['cat-file', '-e', `${ref}:${file}`], { silent: true });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * The real gitdir. In a submodule or linked worktree `.git` is a file
   * pointing at it, so build gitdir paths from here, not by joining `'.git'`.
   */
  private gitDir(): string {
    return resolveGitDirs(this.repoPath).gitDir;
  }

  getActivityLog() {
    return this.activityLog;
  }

  async getReflog(limit = 200, ref = 'HEAD'): Promise<{ entries: Array<{
    hash: string;
    shortHash: string;
    selector: string;
    message: string;
    date: string;
    dangling: boolean;
  }>; hasMore: boolean }> {
    const SEP = '\x1f';
    try {
      const out = await this.exec([
        'reflog', 'show', ref,
        `--format=%H${SEP}%h${SEP}%gd${SEP}%gs`,
        `--date=iso`,
        `-n`, String(limit + 1),
      ], { silent: true });

      const refName = ref === 'HEAD' ? 'HEAD' : ref.replace(/^refs\/(heads|remotes)\//, '');
      const allLines = out.trim().split('\n').filter(Boolean);
      const hasMore = allLines.length > limit;
      const lines = hasMore ? allLines.slice(0, limit) : allLines;

      const entries = lines.map((line, i) => {
        const parts = line.split(SEP);
        // %gd with --date=iso gives "HEAD@{2026-05-02 10:00:00 +0900}" — extract the date inside {}
        const rawSelector = parts[2] ?? '';
        const dateMatch = rawSelector.match(/\{([^}]+)\}/);
        return {
          hash:      parts[0] ?? '',
          shortHash: parts[1] ?? '',
          selector:  `${refName}@{${i}}`,
          message:   parts[3] ?? '',
          date:      dateMatch ? dateMatch[1] : '',
          dangling:  false,
        };
      });

      if (entries.length > 0) {
        // Probe the exact reflog hashes with `cat-file --batch-check` instead
        // of walking the 5000 newest reachable commits. The old cap caused
        // false-positive dangling flags on any repo larger than 5000 commits.
        // cat-file emits "<hash> missing" for objects that no longer exist
        // and "<hash> <type> <size>" for ones that do, so we treat the
        // entry as dangling only when explicitly reported missing.
        const uniqueHashes = Array.from(new Set(entries.map(e => e.hash).filter(Boolean)));
        if (uniqueHashes.length > 0) {
          try {
            const out = await this.exec(['cat-file', '--batch-check'], {
              silent: true,
              stdin: uniqueHashes.join('\n') + '\n',
            });
            const missing = new Set<string>();
            for (const line of out.split('\n')) {
              const m = line.match(/^([0-9a-f]+)\s+missing\b/);
              if (m) missing.add(m[1]);
            }
            for (const entry of entries) {
              entry.dangling = missing.has(entry.hash);
            }
          } catch (err) {
            this.warn('reflog dangling detection failed', err);
          }
        }
      }

      return { entries, hasMore };
    } catch (err) {
      // Surface real failures so the user sees that the reflog tab didn't load
      // for a reason (bad ref, permission, missing HEAD), not just an empty list.
      this.warn('failed to get reflog', err);
      return { entries: [], hasMore: false };
    }
  }

  /**
   * Verify a single commit's signature on demand (for the Commit Details
   * panel). Unlike the graph-wide setting, this only verifies one commit so it
   * is cheap regardless of repo size. Failures degrade to "no signature" rather
   * than throwing, so the panel never breaks on an unverifiable commit.
   */
  async getCommitSignature(hash: string): Promise<CommitSignature> {
    this.assertSafeRef(hash, 'getCommitSignature');
    try {
      const out = await this.exec(
        ['show', '--no-patch', '--format=%G?%x00%GS%x00%GK', hash],
        { silent: true },
      );
      const [code = '', signer = '', keyId = ''] = out.split('\x00');
      const sig: CommitSignature = { status: mapSignatureStatus(code) ?? 'none' };
      const signerTrimmed = signer.trim();
      const keyIdTrimmed = keyId.trim();
      if (signerTrimmed) sig.signer = signerTrimmed;
      if (keyIdTrimmed) sig.keyId = keyIdTrimmed;
      return sig;
    } catch (err) {
      this.warn('failed to get commit signature', err);
      return { status: 'none' };
    }
  }

  /** Max hashes per `git log --no-walk` call, keeping the command line well
   *  under Windows' length limit. */
  private static readonly SIGNATURE_BATCH_SIZE = 100;
  private static readonly SIGNATURE_CONCURRENCY = 3;

  /**
   * Verify the signatures of specific commits (the graph's visible rows) in
   * batches. Only the given hashes are verified, so the cost is bounded by
   * what the user is looking at, not by repo size (issue #73). A failing batch
   * is logged and skipped: missing statuses just mean no icon.
   */
  async getSignatureStatuses(hashes: string[]): Promise<Record<string, SignatureStatus>> {
    const unique = [...new Set(hashes)];
    for (const h of unique) this.assertSafeRef(h, 'getSignatureStatuses');
    const result: Record<string, SignatureStatus> = {};
    const batches: string[][] = [];
    for (let i = 0; i < unique.length; i += GitService.SIGNATURE_BATCH_SIZE) {
      batches.push(unique.slice(i, i + GitService.SIGNATURE_BATCH_SIZE));
    }
    // GPG/SSH verification per commit is the real cost, so a few batches run at once.
    await mapLimit(batches, GitService.SIGNATURE_CONCURRENCY, async batch => {
      try {
        const out = await this.exec(
          // --ignore-missing: a hash gone from the repo (pruned reflog commit,
          // a stale request right after a repo switch) is skipped instead of
          // failing the whole batch with "bad object".
          ['log', '--no-walk=unsorted', '--ignore-missing', '--format=%H%x00%G?', ...batch],
          { silent: true },
        );
        for (const line of out.split('\n')) {
          const [hash, code = ''] = line.trim().split('\x00');
          if (hash) result[hash] = mapSignatureStatus(code) ?? 'none';
        }
      } catch (err) {
        // Log only, not warn(): that surfaces an error toast, and a missing
        // status just means no icon. The webview retries on the next refresh.
        logWarning('failed to get signature statuses', err);
      }
    });
    return result;
  }

  /**
   * How stdout is turned into a string:
   * - `utf8` (default): git's own output (refs, log formats, porcelain).
   * - `content`: carries file bytes (diffs, `show <ref>:<file>`); decoded via
   *   {@link decodeContent} so non-UTF-8 files honour the fallback encoding.
   * - `binary`: latin1, one char per byte, for patches that are fed back to
   *   git and must round-trip byte-exact whatever the file's encoding.
   * - `base64`: the raw bytes base64-encoded (images for the webview).
   */
  private exec(args: string[], options?: {
    stdin?: string | Buffer;
    timeout?: number;
    silent?: boolean;
    maxBufferBytes?: number;
    decode?: 'utf8' | 'content' | 'binary' | 'base64';
    /** Extra environment for this command only, on top of spawnEnv(). */
    env?: Record<string, string>;
  }): Promise<string> {
    const startTime = Date.now();
    const command = `git ${args.join(' ')}`;
    const timeoutMs = options?.timeout ?? this.defaultTimeoutMs;
    const maxBytes = options?.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;

    // Force literal UTF-8 pathnames in every command's output. With the
    // default core.quotePath=true, git dquote-escapes non-ASCII paths (e.g.
    // "\355\225\234.txt"), which left the file list (status/name-status/
    // ls-tree) showing escaped paths while the diff view unescaped them — so
    // clicking a non-ASCII (Korean, etc.) file opened no diff. Applied as a
    // `-c` override so it's global, but kept out of the activity-log command
    // string to avoid clutter.
    const spawnArgs = ['-c', 'core.quotePath=false', ...args];

    return new Promise((resolve, reject) => {
      const proc = spawn(getGitBinaryPath(), spawnArgs, {
        cwd: this.repoPath,
        env: this.spawnEnv(options?.env),
      });

      const recordActivity = (success: boolean) => {
        if (options?.silent) return;
        const logCommand = command.length > 500 ? command.substring(0, 500) + '…' : command;
        this.activityLog.unshift({
          command: logCommand,
          timestamp: new Date().toISOString(),
          success,
          duration: Date.now() - startTime,
        });
        if (this.activityLog.length > 200) {
          this.activityLog.length = 200;
        }
      };

      const killHard = () => {
        try { proc.kill('SIGTERM'); } catch { /* already dead */ }
        setTimeout(() => { try { proc.kill('SIGKILL'); } catch { /* already dead */ } }, 5000);
      };

      // Several exit paths can race (timeout, buffer overflow, close, spawn
      // error). Guard so only the first settles the promise and writes one
      // activity-log entry — previously a timeout logged once, then the
      // subsequent process 'close' logged the same command a second time.
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        killHard();
        recordActivity(false);
        reject(new GitError(`Command timed out after ${timeoutMs}ms`, null, args));
      }, timeoutMs);

      if (options?.stdin) {
        // git may close stdin before consuming everything (e.g. it rejects a
        // patch early). The resulting EPIPE surfaces as a writable-stream
        // 'error' event; without a listener Node rethrows it as an
        // uncaughtException and takes down the extension host. The process
        // exit is handled by the 'close'/'error' handlers below, so swallow it.
        proc.stdin.on('error', () => { /* EPIPE on early git exit */ });
        proc.stdin.write(options.stdin);
        proc.stdin.end();
      }

      // Bound stdout/stderr to prevent a pathological git invocation from
      // exhausting the extension host's memory. Overflow rejects immediately
      // and signals the process to terminate.
      const stdoutP = bufferStream(proc.stdout, maxBytes);
      const stderrP = bufferStream(proc.stderr, maxBytes);
      const onOverflow = (label: 'stdout' | 'stderr') => (err: unknown) => {
        if (!(err instanceof BufferOverflowError)) return;
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        killHard();
        recordActivity(false);
        reject(new GitError(
          `git ${args[0] ?? ''}: ${label} exceeded ${err.limitBytes} bytes`,
          null,
          args,
        ));
      };
      stdoutP.catch(onOverflow('stdout'));
      stderrP.catch(onOverflow('stderr'));

      proc.on('close', (code) => {
        clearTimeout(timer);
        // If overflow already rejected, these resolve to empty buffers via the
        // swallow below; the prior reject() wins.
        void Promise.all([
          stdoutP.catch(() => Buffer.alloc(0)),
          stderrP.catch(() => Buffer.alloc(0)),
        ]).then(([stdoutBuf, stderrBuf]) => {
          // A timeout or overflow may have already settled while we awaited the
          // buffers; if so, don't log or resolve a second time.
          if (settled) return;
          settled = true;
          recordActivity(code === 0);
          // `settled` is already set, so a throw while decoding must still
          // reject here or the caller would wait forever.
          try {
            const stdout = options?.decode === 'content'
              ? decodeContent(stdoutBuf, this.fallbackEncoding)
              : stdoutBuf.toString(options?.decode === 'binary' ? 'latin1' : options?.decode === 'base64' ? 'base64' : 'utf8');
            if (code === 0) {
              resolve(stdout);
            } else {
              reject(new GitError(stderrBuf.toString(), code, args, stdout));
            }
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        });
      });

      proc.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        recordActivity(false);
        reject(new GitError(err.message, null, args));
      });
    });
  }

  /**
   * The stash commits, read alongside the main log rather than after it. Their
   * refs are replaced by a stash badge, so no remote names are needed to parse them.
   */
  private async readStashCommits(stashes: StashEntry[]): Promise<Commit[]> {
    const stashHashes = stashes.map(s => s.hash).filter(Boolean) as string[];
    if (stashHashes.length === 0) return [];
    try {
      return parseLog(await this.exec(['log', '--no-walk', `--format=${GitService.BASE_LOG_FORMAT}`, ...stashHashes]));
    } catch (err) {
      this.warn('stash log error', err);
      return [];
    }
  }

  /**
   * Splice each stash in as its own row directly above its base commit, with
   * the stash badge as its only ref. Stashes whose base isn't in `commits`
   * are left out (#52). Mutates `commits`.
   */
  private insertStashRows(commits: Commit[], stashes: StashEntry[], stashCommits: Commit[]): void {
    if (stashCommits.length === 0) return;
    const stashMap = new Map(stashes.map(s => [s.hash, s]));
    const commitHashIndex = new Map<string, number>();
    for (let i = 0; i < commits.length; i++) commitHashIndex.set(commits[i].hash, i);

    const insertions: Array<{ idx: number; order: number; commit: Commit }> = [];
    for (let i = 0; i < stashCommits.length; i++) {
      const sc = stashCommits[i];
      const stash = stashMap.get(sc.hash);
      // Keep only first parent (base commit), drop index/untracked parents
      sc.parents = sc.parents.length > 0 ? [sc.parents[0]] : [];
      // Replace refs with stash badge
      sc.refs = [{ type: 'stash' as const, name: `stash@{${stash?.index ?? i}}` }];
      // Use stash message as subject
      if (stash?.message) sc.subject = stash.message;
      // Insert the stash row directly above its base commit (the array is
      // newest-first, so splicing at the parent's index places the stash
      // just before — i.e. visually on top of — the commit it was created
      // from). If the base commit isn't in the loaded window yet, hide the
      // stash rather than pinning it to the top as an orphaned badge (#52):
      // `--max-count` truncates the date-ordered walk to the newest N
      // commits, so an old stash's base falls outside the window until the
      // user loads more. Once a bigger `limit` pulls the base into the
      // window, the stash reappears attached to the tree. Hidden stashes
      // stay accessible in the sidebar Stash view.
      const parentIdx = commitHashIndex.get(sc.parents[0]);
      if (parentIdx !== undefined) {
        insertions.push({ idx: parentIdx, order: stash?.index ?? i, commit: sc });
      }
    }
    // Sort descending so earlier splices don't shift later indices. Stashes on
    // the same base each splice in on top of the last, so the oldest goes in
    // first and stash@{0}, the newest, ends up on top as in `git log`.
    insertions.sort((a, b) => b.idx - a.idx || b.order - a.order);
    for (const { idx, commit } of insertions) {
      commits.splice(idx, 0, commit);
    }
  }

  /** Unset falls back to topological, matching the `gitGraphPlus.graphSortOrder`
   *  default. It is also the cheap order on large repos: the commit-graph file
   *  holds generation numbers and committer dates but no author dates, so
   *  --author-date-order must read every commit object. */
  private static sortOrderFlag(sortOrder: LogOptions['sortOrder']): string {
    return sortOrder === 'author-date' ? '--author-date-order'
      : sortOrder === 'date' ? '--date-order'
      : '--topo-order';
  }

  async log(options?: LogOptions): Promise<Commit[]> {
    const format = GitService.BASE_LOG_FORMAT;
    const args = [
      'log',
      `--format=${format}`,
      // Full ref names in %D, so parseRefs can tell local from remote branches.
      '--decorate=full',
    ];

    if (options?.branches && options.branches.length > 0) {
      for (const branch of options.branches) {
        this.assertSafeRef(branch, 'log');
        args.push(branch);
      }
    } else if (!options?.remoteFilter || options.remoteFilter.length === 0) {
      args.push(...GitService.HISTORY_REFS);
    } else {
      for (const source of options.remoteFilter) {
        if (source === 'local') {
          args.push('--glob=refs/heads');
        } else {
          args.push(`--glob=refs/remotes/${source}`);
        }
      }
      // Omit --glob=refs/tags when filtering: tags on reachable commits still appear via %D,
      // but tag-only commits outside the selected scope are correctly excluded.
    }

    args.push(GitService.sortOrderFlag(options?.sortOrder));

    if (options?.limit) {
      args.push(`--max-count=${options.limit}`);
    }

    if (options?.skip) {
      args.push(`--skip=${options.skip}`);
    }

    if (options?.branch) {
      this.assertSafeRef(options.branch, 'log');
      args.push(options.branch);
    }

    // The uncommitted summary is independent of the walk, so start `git status`
    // now and let it run alongside the stash list and the log rather than after
    // them. It never rejects (failures become a warning). Pages past the first
    // don't show it.
    const uncommittedRow = options?.skip ? Promise.resolve(null) : this.uncommittedRow();

    // Include each stash's base commit as an extra rev-list start point so git
    // walks the stash's ancestry down to where it rejoins the main history.
    // Without this, a stash whose original branch was rebased or deleted has a
    // base commit that's unreachable from any branch/tag, so it floats orphaned
    // instead of attaching to the tree (#52). Restrict this to the unfiltered
    // first page: with branch/remote filters or pagination the extra ancestry
    // would leak commits outside the requested scope.
    const unfiltered =
      !options?.skip &&
      !options?.branch &&
      (!options?.branches || options.branches.length === 0) &&
      (!options?.remoteFilter || options.remoteFilter.length === 0);

    // Resolve stashes before running the log: their base commits may become
    // extra walk start points (below). "Show reflog commits" (#64): every
    // commit the HEAD/local-branch reflogs remember becomes one too, so
    // pre-rebase/amend/reset copies show up. Neither depends on the other.
    const [stashes, reflogTips] = await Promise.all([
      this.stashList(),
      unfiltered && options?.includeReflog ? this.reflogTips() : Promise.resolve([]),
    ]);
    if (unfiltered) {
      const seen = new Set<string>();
      for (const s of stashes) {
        const base = s.parentHash;
        if (base && /^[0-9a-f]{7,64}$/i.test(base) && !seen.has(base)) {
          seen.add(base);
          args.push(base);
        }
      }
    }

    // Reflog tips go through --stdin: a long reflog would overflow the Windows
    // command-line limit as arguments.
    if (reflogTips.length > 0) args.push('--stdin');

    // A selected branch can share its name with a working-tree path. Must come
    // after every revision option (including --stdin): anything past `--` is a path.
    args.push('--');

    const [raw, remoteNames, stashCommits] = await Promise.all([
      reflogTips.length > 0 ? this.exec(args, { stdin: reflogTips.join('\n') + '\n' }) : this.exec(args),
      this.getRemoteNames(),
      this.readStashCommits(stashes),
    ]);
    const commits = parseLog(raw, remoteNames);

    // Insert stash commits into the graph as separate rows
    this.insertStashRows(commits, stashes, stashCommits);

    if (reflogTips.length > 0) markUnreachable(commits);

    // The UNCOMMITTED summary row belongs only at the very top of the graph.
    // Skip it on paginated (skip>0) pages, otherwise every page would prepend
    // a duplicate row.
    if (commits.length > 0 && !options?.skip) {
      const row = await uncommittedRow;
      if (row) commits.unshift(row);
    }

    return commits;
  }

  /**
   * The subset of `refs` that still name a commit, in their order, from one
   * `git cat-file --batch-check`. A graph branch filter can outlive its
   * branch (deleted or renamed, here or in a terminal), and `git log` fails
   * outright on one unknown revision.
   */
  async existingRefs(refs: string[]): Promise<string[]> {
    const names = refs.filter(r => typeof r === 'string' && r.length > 0 && !/[\r\n]/.test(r));
    if (names.length === 0) return [];
    const out = await this.exec(['cat-file', '--batch-check'], { stdin: names.join('\n') + '\n', silent: true });
    const lines = out.split('\n');
    return names.filter((_, i) => {
      const line = lines[i] ?? '';
      return line !== '' && !line.endsWith(' missing') && !line.endsWith(' ambiguous');
    });
  }

  // One commit-graph write per repository at a time, across instances.
  private static commitGraphWrites = new Map<string, Promise<CommitGraphResult>>();

  /**
   * Write or refresh the repository's commit-graph file when that is safe and
   * useful. Without it `git log --topo-order` (the graph's order) reads every
   * commit before printing the first one: ~7.8s for the first page of a
   * 1M-commit repo, ~0.7s with the file. It is the same file `git gc` writes by
   * default; it never changes history, and git falls back to reading commits
   * when it is missing or stale. Skipped when:
   * - git is older than {@link MIN_COMMIT_GRAPH_GIT};
   * - the clone is shallow (git doesn't use the file there);
   * - `core.commitGraph` or `gc.writeCommitGraph` is false (the user opted out);
   * - a split chain exists (`git maintenance` or the user manages it);
   * - the single file is younger than `maxAgeMs`.
   * Never throws; a failed write is only recorded in the activity log.
   */
  async ensureCommitGraph(maxAgeMs = COMMIT_GRAPH_MAX_AGE_MS): Promise<CommitGraphResult> {
    const key = this.repoPath;
    const running = GitService.commitGraphWrites.get(key);
    if (running) return running;
    const p = this.doEnsureCommitGraph(maxAgeMs).finally(() => GitService.commitGraphWrites.delete(key));
    GitService.commitGraphWrites.set(key, p);
    return p;
  }

  private async doEnsureCommitGraph(maxAgeMs: number): Promise<CommitGraphResult> {
    try {
      const version = await getGitVersion();
      if (!version || !gitVersionAtLeast(version, MIN_COMMIT_GRAPH_GIT)) return 'old-git';

      const { gitDir, commonDir } = resolveGitDirs(this.repoPath);
      if (existsSync(join(commonDir, 'shallow')) || existsSync(join(gitDir, 'shallow'))) return 'shallow';

      // `--type=bool` normalizes yes/on/1 and friends; exit 1 = neither is set.
      const cfg = await this.exec(
        ['config', '--type=bool', '--get-regexp', '^(core\\.commitgraph|gc\\.writecommitgraph)$'],
        { silent: true },
      ).catch(() => '');
      if (/ false$/m.test(cfg)) return 'disabled-by-config';

      const info = join(commonDir, 'objects', 'info');
      if (existsSync(join(info, 'commit-graphs', 'commit-graph-chain'))) return 'managed-chain';
      const file = await stat(join(info, 'commit-graph')).catch(() => null);
      if (file && Date.now() - file.mtimeMs < maxAgeMs) return 'up-to-date';

      // A full rewrite rather than an incremental (--split) layer: simpler,
      // and the file stays a single layer like `git gc` leaves it.
      await this.exec(['commit-graph', 'write', '--reachable', '--no-progress'], {
        timeout: Math.max(this.defaultTimeoutMs, GitService.NETWORK_TIMEOUT_MS),
      });
      return 'written';
    } catch (err) {
      logWarning('commit-graph write skipped', err);
      return 'failed';
    }
  }

  /**
   * The synthetic "Uncommitted changes (N)" row shown at the top of the graph,
   * or null when the working tree and index are clean (or status fails, which
   * is reported as a warning). Used by log() and by the panel's status-only
   * refresh, which swaps just this row into the last loaded log.
   */
  async uncommittedRow(): Promise<Commit | null> {
    try {
      // `-uall` is intentional: it lists every untracked file individually
      // (instead of collapsing untracked directories like the default
      // `-unormal`) so the "Uncommitted changes (N)" summary row and the
      // staged/unstaged counts match what the detail panel shows file-for-file.
      // .gitignore is still honored, so on a normal repo this stays cheap; the
      // only pathological case is a large *non-ignored* untracked tree, which
      // is rare and which we accept in exchange for accurate counts.
      const entries = parseStatusPorcelainZ(await this.exec(['status', '--porcelain', '-z', '-uall']));
      if (entries.length === 0) return null;
      let staged = 0, unstaged = 0;
      for (const { x, y } of entries) {
        if (x !== ' ' && x !== '?') staged++;
        if (y !== ' ' && y !== '?') unstaged++;
        if (x === '?' && y === '?') unstaged++;
      }
      return {
        hash: 'UNCOMMITTED',
        abbreviatedHash: 'UNCOMMITTED',
        parents: [],
        refs: [],
        subject: `Uncommitted changes (${entries.length})`,
        body: JSON.stringify({ staged, unstaged }),
        author: { name: '', email: '', date: '' },
        committer: { name: '', email: '', date: '' },
      };
    } catch (err) {
      this.warn('failed to check uncommitted status', err);
      return null;
    }
  }

  /**
   * Unique commits recorded in the HEAD and local-branch reflogs. `refs/stash`
   * is deliberately left out (its WIP/index/untracked commits already render
   * as stash rows), which is why this isn't `git log --reflog`: `--exclude`
   * doesn't apply to `--reflog`. Empty when there is no reflog to read
   * (e.g. an unborn branch), so the graph falls back to its normal content.
   */
  private async reflogTips(): Promise<string[]> {
    try {
      const raw = await this.exec(['log', '-g', '--format=%H', 'HEAD', '--glob=refs/heads'], { silent: true });
      return [...new Set(raw.split('\n').map(l => l.trim()).filter(l => /^[0-9a-f]{40,64}$/i.test(l)))];
    } catch {
      return [];
    }
  }

  /**
   * Fetches one pinned slice of history starting at `hash` — the commit the
   * user asked to reveal from the reflog. The hash is the sole walk start
   * point (no `--all`, no ref globs), so this also works for dangling or
   * otherwise unreachable commits: `git log <hash>` walks the object's
   * ancestry regardless of which refs (if any) point at it.
   */
  async logPinnedCommit(
    hash: string,
    limit?: number,
    options?: Pick<LogOptions, 'sortOrder'>,
  ): Promise<Commit[]> {
    this.assertSafeRef(hash, 'logPinnedCommit');
    if (!/^[0-9a-f]{4,64}$/i.test(hash)) {
      throw new GitError(`Invalid commit hash: ${hash}`, null, []);
    }
    // Same format and ordering as log(), so the pinned slice lays out and
    // renders like the normal graph under the user's settings.
    const format = GitService.BASE_LOG_FORMAT;
    const args = [
      'log',
      `--format=${format}`,
      // Full ref names in %D, so parseRefs can tell local from remote branches.
      '--decorate=full',
      GitService.sortOrderFlag(options?.sortOrder),
      `--max-count=${limit ?? 200}`,
      hash,
    ];
    const [raw, remoteNames, stash] = await Promise.all([
      this.exec(args),
      this.getRemoteNames(),
      this.stashList().then(async stashes => ({ stashes, commits: await this.readStashCommits(stashes) })),
    ]);
    const commits = parseLog(raw, remoteNames);
    // Stashes based on commits in the slice show up attached, as in log().
    this.insertStashRows(commits, stash.stashes, stash.commits);
    return commits;
  }

  private invalidateRemoteNames(): void {
    GitService.remoteNames.cache.delete(this.repoPath);
    // A read already running may have seen the old list; don't let it land.
    GitService.remoteNames.reads.delete(this.repoPath);
  }

  private async getRemoteNames(): Promise<string[]> {
    const { cache, reads } = GitService.remoteNames;
    const hit = cache.get(this.repoPath);
    if (hit && Date.now() - hit.time < GitService.REMOTE_NAMES_TTL_MS) return hit.names;
    // Concurrent callers share one `git remote` process.
    const running = reads.get(this.repoPath);
    if (running) return running;
    const read: Promise<string[]> = this.readRemoteNames(() => reads.get(this.repoPath) === read);
    reads.set(this.repoPath, read);
    return read;
  }

  /** One `git remote` run. `isCurrent` says whether no invalidation happened
   *  meanwhile, so a list read before a remote change is never cached. */
  private async readRemoteNames(isCurrent: () => boolean): Promise<string[]> {
    const { cache, reads } = GitService.remoteNames;
    try {
      const names = (await this.exec(['remote'])).trim().split('\n').filter(Boolean);
      if (isCurrent()) cache.set(this.repoPath, { names, time: Date.now() });
      return names;
    } catch (err) {
      this.warn('failed to get remote names', err);
      return [];
    } finally {
      if (isCurrent()) reads.delete(this.repoPath);
    }
  }

  /**
   * Returns raw `git log --graph` output alongside structured commit data.
   * The graph characters are parsed to determine exact column positions.
   */
  async branches(): Promise<BranchInfo[]> {
    return this.dedupe('branches', async () => {
      // for-each-ref rather than `git branch -a`: the latter also prints the
      // HEAD state as a pseudo-branch ("(HEAD detached at …)", "(no branch,
      // rebasing main)"), which is display text, not a ref. HEAD state comes
      // from head() instead.
      const [raw, remoteNames] = await Promise.all([
        this.exec([
          'for-each-ref',
          '--format=%(HEAD)%(refname:short)%00%(objectname:short)%00%(upstream:short)%00%(upstream:track,nobracket)%00%(refname)',
          'refs/heads', 'refs/remotes',
        ]),
        this.getRemoteNames(),
      ]);
      return parseBranches(raw, remoteNames);
    });
  }

  /**
   * Where HEAD points: its full hash, and whether it is detached (also true
   * while a rebase or bisect is in progress). An unborn HEAD (no commits yet)
   * reports `{ detached: false, hash: '' }`.
   */
  async head(): Promise<HeadInfo> {
    return this.dedupe('head', async () => {
      try {
        const out = await this.exec(['rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD'], { silent: true });
        const [hash = '', ref = ''] = out.trim().split('\n');
        return { detached: ref.trim() === 'HEAD', hash: hash.trim() };
      } catch {
        return { detached: false, hash: '' };
      }
    });
  }

  /**
   * Resolve the repository's default ("main") branch as a local branch name.
   * Tries origin/HEAD first (e.g. refs/remotes/origin/main → "main") and only
   * accepts it if that local branch exists, then falls back to the first of
   * main / master / develop that exists locally. Returns null if none match.
   */
  async defaultBranch(): Promise<string | null> {
    // Read the full name: `--short` turns into `remotes/origin/main` when a
    // local branch `origin/main` exists, and cutting that at the first '/'
    // picked the wrong branch. No origin/HEAD configured reads as ''.
    const [branches, ref] = await Promise.all([
      this.branches(),
      this.exec(['symbolic-ref', 'refs/remotes/origin/HEAD']).then(out => out.trim(), () => ''),
    ]);
    const locals = new Set(branches.filter(b => !b.remote).map(b => b.name));
    const prefix = 'refs/remotes/origin/';
    const name = ref.startsWith(prefix) ? ref.slice(prefix.length) : '';
    if (name && locals.has(name)) return name;
    for (const candidate of ['main', 'master', 'develop']) {
      if (locals.has(candidate)) return candidate;
    }
    return null;
  }

  async tags(): Promise<TagInfo[]> {
    return this.dedupe('tags', async () => {
      const raw = await this.exec([
        'tag', '-l', '--sort=-creatordate', '--format=%(refname:short)%00%(if)%(*objectname:short)%(then)%(*objectname:short)%(else)%(objectname:short)%(end)%00%(objecttype)%00%(contents:subject)%00%(contents:body)%01%02%03',
      ]);
      return parseTags(raw);
    });
  }

  async remotes(): Promise<RemoteInfo[]> {
    return this.dedupe('remotes', async () => {
      const raw = await this.exec(['remote', '-v']);
      return parseRemotes(raw);
    });
  }

  async stashList(): Promise<StashEntry[]> {
    return this.dedupe('stashList', async () => {
      try {
        const raw = await this.exec([
          'stash', 'list', '--format=%gd%x00%gs%x00%aI%x00%P%x00%H',
        ]);
        return parseStashList(raw);
      } catch (err) {
        logWarning('failed to list stashes', err);
        return [];
      }
    });
  }

  // --- Diff (see GitDiff) ---
  private diffsInstance: GitDiff | null = null;
  private get diffs(): GitDiff {
    // Calls go through `this` so a test that stubs exec (or a helper) on this
    // instance reaches them.
    return this.diffsInstance ??= new GitDiff({
      repoPath: this.repoPath,
      fallbackEncoding: () => this.fallbackEncoding,
      exec: (args, options) => this.exec(args, options),
      assertSafeRef: (ref, context) => this.assertSafeRef(ref, context),
      assertSafePath: (path, context) => this.assertSafePath(path, context),
      commitParents: hash => this.commitParents(hash),
      stashList: () => this.stashList(),
      shortHash: hash => this.shortHash(hash),
      getEmptyTreeRef: () => this.getEmptyTreeRef(),
    });
  }

  diff(...args: Parameters<GitDiff['diff']>): ReturnType<GitDiff['diff']> { return this.diffs.diff(...args); }
  getUncommittedFileDiff(...args: Parameters<GitDiff['getUncommittedFileDiff']>): ReturnType<GitDiff['getUncommittedFileDiff']> { return this.diffs.getUncommittedFileDiff(...args); }
  diffCommits(...args: Parameters<GitDiff['diffCommits']>): ReturnType<GitDiff['diffCommits']> { return this.diffs.diffCommits(...args); }
  diffFiles(...args: Parameters<GitDiff['diffFiles']>): ReturnType<GitDiff['diffFiles']> { return this.diffs.diffFiles(...args); }
  showCommitFiles(...args: Parameters<GitDiff['showCommitFiles']>): ReturnType<GitDiff['showCommitFiles']> { return this.diffs.showCommitFiles(...args); }
  getStashDiffEntries(...args: Parameters<GitDiff['getStashDiffEntries']>): ReturnType<GitDiff['getStashDiffEntries']> { return this.diffs.getStashDiffEntries(...args); }
  showCommitDiff(...args: Parameters<GitDiff['showCommitDiff']>): ReturnType<GitDiff['showCommitDiff']> { return this.diffs.showCommitDiff(...args); }
  reverseCommitChanges(...args: Parameters<GitDiff['reverseCommitChanges']>): ReturnType<GitDiff['reverseCommitChanges']> { return this.diffs.reverseCommitChanges(...args); }
  multiCommitFiles(...args: Parameters<GitDiff['multiCommitFiles']>): ReturnType<GitDiff['multiCommitFiles']> { return this.diffs.multiCommitFiles(...args); }
  multiCommitFileSections(...args: Parameters<GitDiff['multiCommitFileSections']>): ReturnType<GitDiff['multiCommitFileSections']> { return this.diffs.multiCommitFileSections(...args); }
  diffCommitToWorking(...args: Parameters<GitDiff['diffCommitToWorking']>): ReturnType<GitDiff['diffCommitToWorking']> { return this.diffs.diffCommitToWorking(...args); }

  /** Whether any of `hashes` is a merge commit, in one git call however many
   *  there are. False when git can't tell (an unknown hash): the command that
   *  follows reports that itself. */
  private async anyMergeCommit(hashes: string[]): Promise<boolean> {
    try {
      const raw = await this.exec(['rev-list', '--no-walk', '--min-parents=2', ...hashes, '--'], { silent: true });
      return raw.trim().length > 0;
    } catch {
      return false;
    }
  }

  private async commitParents(hash: string): Promise<string[]> {
    try {
      const raw = await this.exec(['log', '-1', '--format=%P', hash], { silent: true });
      return raw.trim().split(/\s+/).filter(Boolean);
    } catch {
      return [];
    }
  }


  // --- Branch Management ---

  async isDirty(): Promise<boolean> {
    const raw = await this.exec(['status', '--porcelain', '-uno']);
    return raw.trim().length > 0;
  }

  async getUncommittedDiff(): Promise<{ staged: Array<{ path: string; status: string }>; unstaged: Array<{ path: string; status: string }> }> {
    const raw = await this.exec(['status', '--porcelain', '-z', '-uall']);
    const staged: Array<{ path: string; status: string }> = [];
    const unstaged: Array<{ path: string; status: string }> = [];
    for (const { x, y, path: entryPath } of parseStatusPorcelainZ(raw)) {
      let path = entryPath;
      // Untracked entries with a trailing slash are nested git repositories that
      // aren't registered as submodules — git refuses to descend into them, so
      // they surface as a single directory entry. Strip the slash and mark them
      // so the UI can show a meaningful label instead of an empty diff.
      const isNestedRepo = x === '?' && y === '?' && path.endsWith('/');
      if (isNestedRepo) path = path.slice(0, -1);
      if (x !== ' ' && x !== '?') staged.push({ path, status: x });
      if (y !== ' ' && y !== '?') unstaged.push({ path, status: y });
      if (x === '?' && y === '?') unstaged.push({ path, status: isNestedRepo ? 'N' : 'U' });
    }
    return { staged, unstaged };
  }

  async checkout(ref: string, options?: { force?: boolean; merge?: boolean }): Promise<void> {
    this.assertSafeRef(ref, 'checkout');
    const args = ['checkout'];
    if (options?.force) { args.push('--force'); }
    if (options?.merge) { args.push('--merge'); }
    args.push(ref);
    await this.exec(args);
  }

  /**
   * Check if a ref is a remote branch.
   */
  async isRemoteBranch(ref: string): Promise<boolean> {
    // Remote names may contain '/', so test every remote as a prefix.
    const remoteNames = await this.getRemoteNames();
    return remoteNames.some(r => ref.startsWith(r + '/') && ref.length > r.length + 1);
  }

  async createBranch(name: string, startPoint?: string): Promise<void> {
    this.assertSafeRef(name, 'branch');
    const args = ['branch', name];
    if (startPoint) {
      this.assertSafeRef(startPoint, 'branch');
      args.push(startPoint);
    }
    await this.exec(args);
  }

  async createAndCheckoutBranch(name: string, startPoint?: string, options?: { force?: boolean; merge?: boolean }): Promise<void> {
    this.assertSafeRef(name, 'checkout -b');
    const args = ['checkout'];
    if (options?.force) { args.push('--force'); }
    if (options?.merge) { args.push('--merge'); }
    args.push('-b', name);
    if (startPoint) {
      this.assertSafeRef(startPoint, 'checkout -b');
      if (await this.isRemoteBranch(startPoint)) {
        args.push('--track');
      }
      args.push(startPoint);
    }
    await this.exec(args);
  }

  async deleteBranch(name: string, force?: boolean): Promise<void> {
    this.assertSafeRef(name, 'branch -d');
    await this.exec(['branch', force ? '-D' : '-d', name]);
  }

  async renameBranch(oldName: string, newName: string): Promise<void> {
    this.assertSafeRef(oldName, 'branch -m');
    this.assertSafeRef(newName, 'branch -m');
    await this.exec(['branch', '-m', oldName, newName]);
  }

  // --- Conflict prediction (see ConflictPredictor) ---
  private predictorInstance: ConflictPredictor | null = null;
  private get predictor(): ConflictPredictor {
    // Calls go through `this` so a test that stubs exec on this instance reaches it.
    return this.predictorInstance ??= new ConflictPredictor({
      exec: (args, options) => this.exec(args, options),
      assertSafeRef: (ref, context) => this.assertSafeRef(ref, context),
    });
  }

  predictConflicts(ours: string, theirs: string, mergeBase?: string): Promise<ConflictPrediction> {
    return this.predictor.predictMerge(ours, theirs, mergeBase);
  }
  predictRebaseConflicts(branch: string, onto: string): Promise<ConflictPrediction> {
    return this.predictor.predictRebase(branch, onto);
  }
  predictCherryPickConflicts(commits: string[]): Promise<ConflictPrediction> {
    return this.predictor.predictCherryPick(commits);
  }

  /** The commits in `range`, newest first, at most `limit`; `total` counts
   *  them all. */
  async commitRange(range: CommitRange, limit = 200): Promise<{ commits: Commit[]; total: number }> {
    let revs: string[];
    switch (range.kind) {
      case 'between':
        this.assertSafeRef(range.from, 'log');
        this.assertSafeRef(range.to, 'log');
        revs = [`${range.from}..${range.to}`];
        break;
      case 'notOnRemote':
        this.assertSafeRef(range.remote, 'log');
        this.assertSafeRef(range.to, 'log');
        revs = [range.to, '--not', `--remotes=${range.remote}`];
        break;
      case 'rebase':
        this.assertSafeRef(range.onto, 'log');
        this.assertSafeRef(range.branch, 'log');
        // The same list predictRebase replays: git rebase drops merges and
        // commits whose patch is already upstream.
        revs = ['--no-merges', '--cherry-pick', '--right-only', `${range.onto}...${range.branch}`];
        break;
    }
    const [raw, count, remoteNames] = await Promise.all([
      this.exec(['log', `--format=${GitService.BASE_LOG_FORMAT}`, '--decorate=full', '--topo-order', `--max-count=${limit}`, ...revs, '--']),
      this.exec(['rev-list', '--count', ...revs, '--']),
      this.getRemoteNames(),
    ]);
    return { commits: parseLog(raw, remoteNames), total: parseInt(count.trim(), 10) || 0 };
  }

  /**
   * The message `git merge --squash <source>` leaves in SQUASH_MSG: a
   * "Squashed commit of the following:" header and the incoming commits in
   * `git log` medium format. The flags pin the format against log.* config
   * (mailmap, signatures, decorations, date style) that git merge ignores.
   */
  async squashMergeMessage(source: string): Promise<string> {
    this.assertSafeRef(source, 'log');
    const log = await this.exec([
      'log', '--pretty=medium', '--no-decorate', '--no-abbrev-commit', '--no-mailmap',
      '--no-show-signature', '--no-notes', '--date=default', '--no-color',
      `HEAD..${source}`, '--',
    ]);
    return `Squashed commit of the following:\n\n${log}`;
  }

  async merge(branch: string, options?: { noFf?: boolean; ffOnly?: boolean; squash?: boolean; message?: string }): Promise<void> {
    this.assertSafeRef(branch, 'merge');
    const args = ['merge', branch];
    if (options?.noFf) {
      args.push('--no-ff');
    }
    if (options?.ffOnly) {
      args.push('--ff-only');
    }
    if (options?.squash) {
      args.push('--squash');
    }
    await this.exec(args);
    if (options?.squash) {
      // Without a message, git's own SQUASH_MSG is used.
      await this.exec(options.message?.trim() ? ['commit', '-m', options.message] : ['commit', '--no-edit']);
    }
  }

  async abortMerge(): Promise<void> {
    await this.exec(['merge', '--abort']);
  }

  /** Fast-forward a local branch to a source ref WITHOUT checking it out, via a
   *  local refspec fetch (`git fetch . <src>:<local>`). Because no `+` is used,
   *  git rejects the update when it is not a fast-forward, so diverged local
   *  commits are never clobbered. Works offline against an already-fetched
   *  remote-tracking ref and leaves the working tree / current branch untouched. */
  async fastForwardRef(localBranch: string, sourceRef: string): Promise<void> {
    this.assertSafeRef(localBranch, 'fast-forward');
    this.assertSafeRef(sourceRef, 'fast-forward');
    await this.exec(['fetch', '.', `${sourceRef}:${localBranch}`]);
  }

  // --- Remote Management, Rebase ---

  async fetch(remote?: string, options?: { prune?: boolean }): Promise<string> {
    const args = ['fetch'];
    if (remote) {
      this.assertSafeRef(remote, 'fetch');
      args.push(remote);
    } else {
      args.push('--all');
    }
    if (options?.prune) {
      args.push('--prune');
    }
    args.push('--progress');
    return this.execWithAuthRetry(args, remote);
  }

  async pull(remote?: string, branch?: string, options?: { rebase?: boolean; autostash?: boolean }): Promise<string> {
    const args = ['pull'];
    // git stashes the local changes and restores them once the pull is done,
    // after the user resolves any conflict it stops at. Like --no-rebase,
    // an explicit false overrides rebase.autoStash / merge.autoStash.
    if (options?.autostash === true) {
      args.push('--autostash');
    } else if (options?.autostash === false) {
      args.push('--no-autostash');
    }
    // An explicit false means "merge": without --no-rebase, pull.rebase in the
    // user's config would still rebase. Undefined leaves it to that config.
    if (options?.rebase === true) {
      args.push('--rebase');
    } else if (options?.rebase === false) {
      args.push('--no-rebase');
    }
    if (remote) {
      this.assertSafeRef(remote, 'pull');
      args.push(remote);
      if (branch) {
        this.assertSafeRef(branch, 'pull');
        args.push(branch);
      }
    }
    return this.execWithAuthRetry(args, remote);
  }

  async push(remote?: string, branch?: string, options?: { force?: 'with-lease' | 'force'; setUpstream?: boolean }): Promise<string> {
    const args = ['push'];
    if (options?.force === 'force') {
      args.push('--force');
    } else if (options?.force === 'with-lease') {
      args.push('--force-with-lease');
    }
    if (options?.setUpstream) {
      args.push('-u');
    }
    if (remote) {
      this.assertSafeRef(remote, 'push');
      args.push(remote);
      if (branch) {
        this.assertSafeRef(branch, 'push');
        // Use full refspec to avoid ambiguity when tag and branch names collide
        args.push(`refs/heads/${branch}`);
      }
    }
    return this.execWithAuthRetry(args, remote);
  }

  /**
   * Pushes the current branch, used by the PushModal (which sends no
   * remote/branch when it detects an upstream) and by "push after
   * rebase/merge/…" follow-up actions. Mirrors the PushModal convention: when
   * the branch has an upstream we push with no remote/refspec (git resolves it
   * from the upstream); when it doesn't, we set upstream (-u) on the default
   * remote (origin if present, else the first remote). With no remotes
   * configured the push is skipped.
   *
   * `git branch -m old new` keeps the upstream config pointing at the old
   * branch (`branch.new.merge = refs/heads/old`), so a bare `git push` fails
   * with "The upstream branch of your current branch does not match". In that
   * case publish the renamed branch under its real name and retarget the
   * upstream (-u), which also makes later bare pushes work.
   */
  async pushCurrentBranch(options?: { force?: 'with-lease' | 'force' }): Promise<PushOutcome> {
    const current = (await this.branches()).find(b => b.current);
    if (!current) {
      throw new GitError('No current branch to push (detached HEAD)', null, []);
    }
    if (current.upstream) {
      const renamedRemote = await this.renamedUpstreamRemote(current.name);
      if (renamedRemote) {
        await this.push(renamedRemote, current.name, { force: options?.force, setUpstream: true });
        return { pushed: true };
      }
      await this.push(undefined, undefined, { force: options?.force });
      return { pushed: true };
    }
    const target = await this.defaultPushRemote();
    if ('reason' in target) return { pushed: false, reason: target.reason };
    await this.push(target.remote, current.name, { force: options?.force, setUpstream: true });
    return { pushed: true };
  }

  /**
   * When a bare `git push` of `branch` would be refused because its upstream
   * ref is named differently (e.g. after `git branch -m`, #97), returns the
   * upstream's remote so the caller can publish under the local name instead.
   * Returns null when a bare push is fine:
   * - the upstream ref has the same name, or the upstream is a local branch;
   * - `push.default` is anything but `simple` (or unset): `upstream`/`tracking`
   *   push to the differently named upstream on purpose, and the rest
   *   (`current`/`matching`/`nothing`) never check the upstream name.
   * Remote and ref come from git (`%(upstream:remotename)`/`remoteref`), not
   * from splitting `origin/x`, since remote names may contain '/'.
   */
  private async renamedUpstreamRemote(branch: string): Promise<string | null> {
    const pushDefault = (await this.exec(['config', '--get', 'push.default'], { silent: true }).catch(() => '')).trim();
    if (pushDefault && pushDefault !== 'simple') return null;
    const up = await this.upstreamOf(branch);
    if (!up || up.remote === '.') return null;
    return up.remoteRef === `refs/heads/${branch}` ? null : up.remote;
  }

  /** The upstream remote and ref of a local branch, or null when it has none. */
  private async upstreamOf(branch: string): Promise<{ remote: string; remoteRef: string } | null> {
    const out = (await this.exec(
      ['for-each-ref', '--format=%(upstream:remotename)%00%(upstream:remoteref)', `refs/heads/${branch}`],
      { silent: true },
    ).catch(() => '')).trim();
    const [remote, remoteRef] = out.split('\0');
    return remote && remoteRef ? { remote, remoteRef } : null;
  }

  /**
   * Pushes the current branch only up to `hash` (an ancestor of HEAD), leaving
   * the later commits local: `git push <remote> <hash>:<ref>`.
   * With `remote` the target is `<remote>/<current branch>`. Without it the
   * target is the upstream, the way a plain push of the branch would resolve it
   * (a renamed branch goes to its own name, see renamedUpstreamRemote), or the
   * default remote when there is no upstream.
   * A commit source can't set an upstream, so there is no -u here.
   */
  async pushCommit(hash: string, remote?: string, options?: { force?: 'with-lease' | 'force' }): Promise<PushOutcome> {
    this.assertSafeRef(hash, 'push');
    const current = (await this.branches()).find(b => b.current);
    if (!current) {
      throw new GitError('No current branch to push (detached HEAD)', null, []);
    }
    let targetRemote = remote;
    let targetRef = `refs/heads/${current.name}`;
    if (!targetRemote && current.upstream) {
      const up = await this.upstreamOf(current.name);
      if (up) {
        targetRemote = up.remote;
        if (!(await this.renamedUpstreamRemote(current.name))) targetRef = up.remoteRef;
      }
    }
    if (!targetRemote) {
      const fallback = await this.defaultPushRemote();
      if ('reason' in fallback) return { pushed: false, reason: fallback.reason };
      targetRemote = fallback.remote;
    }
    this.assertSafeRef(targetRemote, 'push');
    const args = ['push'];
    if (options?.force === 'force') args.push('--force');
    else if (options?.force === 'with-lease') args.push('--force-with-lease');
    args.push(targetRemote, `${hash}:${targetRef}`);
    await this.execWithAuthRetry(args, targetRemote);
    return { pushed: true };
  }

  /**
   * Publishes a specific branch to the default remote with -u, used by the
   * "publish to remote" follow-up when creating a branch. Works whether or not
   * the branch is currently checked out. Skipped when no remotes are configured.
   */
  async publishBranch(name: string): Promise<PushOutcome> {
    this.assertSafeRef(name, 'push -u');
    const target = await this.defaultPushRemote();
    if ('reason' in target) return { pushed: false, reason: target.reason };
    await this.push(target.remote, name, { setUpstream: true });
    return { pushed: true };
  }

  /**
   * The remote to push to when none is named: the one config picks, in git's
   * order (`branch.<current>.pushRemote`, `remote.pushDefault`,
   * `branch.<current>.remote`), else the repo's only remote. With several
   * remotes and no config, `ambiguous-remote`: git would fall back to
   * `origin`, but whether that is the fork or the upstream is the user's call.
   */
  private async defaultPushRemote(): Promise<{ remote: string } | { reason: NoPushRemoteReason }> {
    // Usually cached; a repo without remotes needs no further git calls.
    const remotes = await this.getRemoteNames();
    if (remotes.length === 0) {
      return { reason: 'no-remote' };
    }
    const config = async (key: string) =>
      (await this.exec(['config', '--get', key], { silent: true }).catch(() => '')).trim();
    const [branch, pushDefault] = await Promise.all([
      this.exec(['symbolic-ref', '--short', '-q', 'HEAD'], { silent: true }).then(out => out.trim(), () => ''),
      config('remote.pushDefault'),
    ]);
    const [branchPushRemote, branchRemote] = branch
      ? await Promise.all([config(`branch.${branch}.pushRemote`), config(`branch.${branch}.remote`)])
      : ['', ''];
    // A candidate may be a URL or '.' (the local repo); only a named remote counts.
    const configured = [branchPushRemote, pushDefault, branchRemote].find(c => c && remotes.includes(c));
    if (configured) return { remote: configured };
    return remotes.length === 1 ? { remote: remotes[0] } : { reason: 'ambiguous-remote' };
  }

  /** `remote`, or the default push remote; throws when the repo has none. */
  private async pushRemoteOr(remote: string | undefined, context: string): Promise<string> {
    if (remote) {
      this.assertSafeRef(remote, context);
      return remote;
    }
    const target = await this.defaultPushRemote();
    if ('reason' in target) throw new NoPushRemoteError(target.reason);
    return target.remote;
  }

  async addRemote(name: string, url: string): Promise<void> {
    this.assertSafeRef(name, 'remote add');
    this.assertSafeRemoteUrl(url);
    await this.exec(['remote', 'add', name, url]);
    this.invalidateRemoteNames();
  }

  /** Accept the URL forms git itself takes for a remote (git-clone(1) "GIT
   *  URLS"): a `scheme://` URL on a built-in transport, the scp-like
   *  `[user@]host:path` (including ~/.ssh/config aliases), and a local path.
   *  Refused: anything git could read as an option, control characters, the
   *  `<transport>::<address>` remote-helper syntax (`ext::` runs a command),
   *  and `scheme://` on a scheme git would hand to a `git-remote-<scheme>`
   *  helper. */
  private assertSafeRemoteUrl(url: string): void {
    if (typeof url !== 'string' || url.trim().length === 0) {
      throw new GitError('Invalid remote URL', null, []);
    }
    if (url.startsWith('-')) {
      throw new GitError(`Remote URL must not start with '-': ${url}`, null, []);
    }
    if (hasControlChars(url)) {
      throw new GitError('Remote URL contains control characters', null, []);
    }
    const helper = url.match(/^([A-Za-z0-9][A-Za-z0-9+.-]*)::/);
    if (helper) {
      throw new GitError(`Unsupported remote URL transport: ${helper[1]}`, null, []);
    }
    const m = url.match(/^([a-z][a-z0-9+.-]*):\/\//i);
    if (m) {
      const allowed = new Set(['http', 'https', 'git', 'ssh', 'git+ssh', 'ssh+git', 'ftp', 'ftps', 'file']);
      if (!allowed.has(m[1].toLowerCase())) {
        throw new GitError(`Unsupported remote URL scheme: ${m[1]}`, null, []);
      }
    }
    // Otherwise it is scp-like (a ':' before any '/') or a local path, both
    // of which git resolves without a remote helper.
  }

  async getRemoteUrl(remote: string): Promise<string> {
    this.assertSafeRef(remote, 'remote get-url');
    const raw = await this.exec(['remote', 'get-url', remote]);
    return raw.trim();
  }

  /**
   * The remote URL to derive a web page from (commit auto-links, "open
   * remote in browser"). `git remote get-url` applies `url.<base>.insteadOf`,
   * which often swaps in an SSH-only host (#127), so prefer the URL as
   * written in the config. Fall back to the rewritten one when the configured
   * value is a shorthand that only makes sense after rewriting (`gh:owner/repo`).
   */
  async getRemoteWebSourceUrl(remote: string): Promise<string> {
    this.assertSafeRef(remote, 'remote get-url');
    // The configured URL usually settles it, so git's rewrite is read only when needed.
    try {
      const raw = await this.exec(['config', '--get-all', `remote.${remote}.url`]);
      const configured = raw.split('\n')[0]?.trim() ?? '';
      if (configured && parseRemoteHost(configured)) return configured;
    } catch {
      // No url key of its own: use what git resolved.
    }
    return this.getRemoteUrl(remote);
  }

  async removeRemote(name: string): Promise<void> {
    this.assertSafeRef(name, 'remote remove');
    await this.exec(['remote', 'remove', name]);
    this.invalidateRemoteNames();
  }

  /** Point an existing remote at a new URL (fetch and push both follow it,
   *  unless a separate pushurl is configured). */
  async setRemoteUrl(name: string, url: string): Promise<void> {
    this.assertSafeRef(name, 'remote set-url');
    this.assertSafeRemoteUrl(url);
    await this.exec(['remote', 'set-url', name, url]);
  }

  // --- User identity (see GitUserConfig) ---
  private userConfigInstance: GitUserConfig | null = null;
  private get userConfig(): GitUserConfig {
    // Calls go through `this` so a test that stubs exec on this instance reaches it.
    return this.userConfigInstance ??= new GitUserConfig({
      exec: (args, options) => this.exec(args, options),
    });
  }

  getUserDetails(): Promise<UserDetails> { return this.userConfig.details(); }
  setUserIdentity(scope: UserConfigScope, name: string, email: string): Promise<void> { return this.userConfig.setIdentity(scope, name, email); }
  unsetUserIdentity(scope: UserConfigScope): Promise<void> { return this.userConfig.unsetIdentity(scope); }

  async setUpstream(localBranch: string, remote: string, remoteBranch: string, options?: { createRemote?: boolean }): Promise<void> {
    this.assertSafeRef(localBranch, 'setUpstream');
    this.assertSafeRef(remote, 'setUpstream');
    this.assertSafeRef(remoteBranch, 'setUpstream');
    if (options?.createRemote) {
      await this.execWithAuthRetry(['push', '-u', remote, `${localBranch}:${remoteBranch}`], remote);
    } else {
      await this.exec(['branch', '--set-upstream-to', `${remote}/${remoteBranch}`, localBranch]);
    }
  }

  async rebase(onto: string, options?: { autostash?: boolean }): Promise<void> {
    this.assertSafeRef(onto, 'rebase');
    const args = ['rebase'];
    if (options?.autostash) {
      args.push('--autostash');
    }
    args.push(onto);
    await this.exec(args);
  }

  async abortRebase(): Promise<void> {
    await this.exec(['rebase', '--abort']);
  }

  async continueRebase(): Promise<void> {
    await this.exec(['rebase', '--continue']);
  }

  async skipRebase(): Promise<void> {
    await this.exec(['rebase', '--skip']);
  }

  /**
   * Interactive rebase: takes a list of todo entries and applies them.
   * Each entry: { action: 'pick'|'squash'|'fixup'|'edit'|'reword'|'drop', hash: string }
   * A null `base` rebases from the root commit (`git rebase -i --root`), so the
   * root itself is in the todo list (#129). `autostash` stashes tracked local
   * changes before the rebase and reapplies them after it (#131).
   */
  async interactiveRebase(
    base: string | null,
    todos: RebaseTodoInput[],
    options?: { autostash?: boolean }
  ): Promise<void> {
    if (base !== null) this.assertSafeRef(base, 'rebase -i');
    const rebaseArgs = ['rebase', '-i', ...(options?.autostash ? ['--autostash'] : []), base ?? '--root'];
    const todoContent = buildRebaseTodo(todos, await this.rebaseUpdateRefs());
    const todoFile = join(this.gitDir(), `ghg-rebase-todo-${randomUUID()}`);

    try {
      await writeFile(todoFile, todoContent, 'utf-8');

      // Use cp/copy to overlay the rebase-todo with our prebuilt one. The path
      // is passed via env var rather than spliced into the command string so
      // that cmd.exe / sh expansion handles repo paths containing &, |, (, ),
      // ^, etc. safely without manual escaping.
      try {
        await this.exec(rebaseArgs, {
          env: { GHG_TODO_FILE: todoFile, GIT_SEQUENCE_EDITOR: `cp -- "$GHG_TODO_FILE"` },
          // A hook or `exec` line that waits for input would otherwise keep the
          // UI busy forever. Long rebases are legitimate, so allow at least the
          // network-operation budget.
          timeout: Math.max(this.defaultTimeoutMs, GitService.NETWORK_TIMEOUT_MS),
        });
      } catch (err) {
        // git rebase -i exits non-zero when it intentionally pauses for an `edit`
        // step or a conflict. In both cases `.git/rebase-merge` (or rebase-apply)
        // remains on disk and the UI banner will guide the user to continue / abort.
        // Treat that as a successful "paused" outcome instead of throwing, which
        // would surface a redundant error dialog on top of the banner. A timeout
        // or spawn failure (no exit code) is still an error.
        if (!(err instanceof GitError) || err.exitCode === null) throw err;
        if (!(await this.rebaseStoppedMidway())) {
          // git refused the todo before applying anything (e.g. an invalid
          // line) yet left the rebase open with HEAD on the base: undo that
          // so the branch and working tree are back as they were.
          if (existsSync(join(this.gitDir(), 'rebase-merge'))) {
            await this.exec(['rebase', '--abort']).catch((abortErr: unknown) => this.warn('rebase --abort failed', abortErr));
          }
          throw err;
        }
      }
    } finally {
      // Best effort: a leftover temp file is harmless and may already be gone.
      await unlink(todoFile).catch(() => {});
    }
  }

  /** Whether an interactive rebase stopped after running at least one todo
   *  line (an `edit`, a conflict, a failing `exec`): git records each line it
   *  ran in rebase-merge/done, which stays empty when the todo was refused. */
  private async rebaseStoppedMidway(): Promise<boolean> {
    const done = await readFile(join(this.gitDir(), 'rebase-merge', 'done'), 'utf-8').catch(() => '');
    return done.trim().length > 0;
  }

  /**
   * The `update-ref` targets git would add to the todo under
   * `rebase.updateRefs`: local branches by the commit they point at, minus
   * any checked out in a worktree (the current branch included), which git
   * leaves alone too. Undefined when the setting is off.
   */
  private async rebaseUpdateRefs(): Promise<Map<string, string[]> | undefined> {
    const enabled = (await this.exec(['config', '--type=bool', '--get', 'rebase.updateRefs'], { silent: true })
      .catch(() => '')).trim() === 'true';
    if (!enabled) return undefined;
    const [raw, worktrees] = await Promise.all([
      this.exec(['for-each-ref', '--format=%(objectname)%00%(refname)', 'refs/heads'], { silent: true }),
      this.worktreeList(),
    ]);
    const checkedOut = new Set(worktrees.map(w => `refs/heads/${w.branch}`));
    const byCommit = new Map<string, string[]>();
    for (const line of raw.split('\n')) {
      const [hash, ref] = line.split('\0');
      if (!hash || !ref || checkedOut.has(ref)) continue;
      const list = byCommit.get(hash);
      if (list) list.push(ref); else byCommit.set(hash, [ref]);
    }
    return byCommit;
  }

  /**
   * Get commits between base and HEAD for interactive rebase preview. A null
   * `base` lists every commit reachable from HEAD, root included (`--root`).
   */
  async getRebaseCommits(base: string | null): Promise<Commit[]> {
    if (base !== null) this.assertSafeRef(base, 'log');
    const args = [
      'log',
      `--format=${GitService.BASE_LOG_FORMAT}`,
      '--decorate=full',
      '--topo-order',
      '--reverse',
      // `git rebase -i` replays a linear list: merges are dropped (their
      // branch's commits stay), and a `pick` of a merge is an invalid todo line.
      '--no-merges',
      base === null ? 'HEAD' : `${base}..HEAD`,
    ];
    const [raw, remoteNames] = await Promise.all([this.exec(args), this.getRemoteNames()]);
    return parseLog(raw, remoteNames);
  }

  // --- Reset & Discard ---

  /**
   * What `reset <ref>` would do to the current branch's history:
   * `lost` = commits reachable from HEAD but not from ref (they leave the
   * branch and survive only in the reflog), `isAncestor` = ref is in HEAD's
   * history (a plain "undo the last N commits" reset).
   */
  async resetImpact(ref: string): Promise<{ lost: number; isAncestor: boolean }> {
    this.assertSafeRef(ref, 'reset');
    const raw = await this.exec(['rev-list', '--count', '--left-right', `HEAD...${ref}`, '--']);
    const [lost, gained] = raw.trim().split(/\s+/).map(n => parseInt(n, 10));
    return { lost: lost || 0, isAncestor: (gained || 0) === 0 };
  }

  async reset(ref: string, mode: 'soft' | 'mixed' | 'hard'): Promise<void> {
    this.assertSafeRef(ref, 'reset');
    await this.exec(['reset', `--${mode}`, ref]);
  }

  /**
   * Amend the last commit (HEAD). Folds whatever is currently staged into HEAD
   * (standard `git commit --amend`); unstaged changes are left untouched.
   * - keepMessage → `--no-edit` (reuse the existing message)
   * - otherwise the (required) message replaces it via `-m`
   * - resetDate → `--date=now` (author date to now)
   * - resetAuthor → `--reset-author` (author identity + date to the current user/now)
   * - only → `--only` (amend message/metadata only; do NOT fold staged changes in)
   */
  async amendCommit(options?: { message?: string; keepMessage?: boolean; resetDate?: boolean; resetAuthor?: boolean; only?: boolean }): Promise<void> {
    const args = ['commit', '--amend'];
    if (options?.only) {
      args.push('--only');
    }
    if (options?.keepMessage) {
      args.push('--no-edit');
    } else {
      const msg = (options?.message ?? '').trim();
      if (!msg) {
        throw new GitError('Commit message is required to amend', null, ['commit', '--amend']);
      }
      // A single -m value keeps embedded newlines verbatim (subject + body),
      // and spawn passes it as one argv entry so no shell escaping is needed.
      args.push('-m', msg);
    }
    if (options?.resetDate) {
      args.push('--date=now');
    }
    if (options?.resetAuthor) {
      args.push('--reset-author');
    }
    await this.exec(args);
  }

  async stageFile(filePath: string): Promise<void> {
    this.assertSafePath(filePath, 'add');
    await this.exec(['add', '--', filePath]);
  }

  async getConflictFiles(): Promise<string[]> {
    try {
      // -z: without it git C-quotes non-ASCII names (core.quotePath), e.g.
      // "\355\225\234.txt", which no longer names the file.
      const raw = await this.exec(['diff', '--name-only', '-z', '--diff-filter=U']);
      return [...new Set(raw.split('\0').filter(Boolean))];
    } catch (err) {
      logWarning('failed to get conflict files', err);
      return [];
    }
  }

  async getOperationState(): Promise<{ type: 'merge' | 'rebase' | 'am' | 'cherry-pick' | 'revert' | 'squash' | null }> {
    // One process answers all three: `cat-file --batch-check` prints `<name> missing`
    // for each that doesn't exist. Reading refs through git (not as files) also
    // finds them where the reftable backend stores them.
    const out = await this.exec(['cat-file', '--batch-check'], {
      stdin: 'MERGE_HEAD\nCHERRY_PICK_HEAD\nREVERT_HEAD\n',
      silent: true,
    }).catch(() => '');
    const [merge, cherryPick, revert] = [0, 1, 2].map(i => {
      const line = out.split('\n')[i] ?? '';
      return line !== '' && !line.endsWith(' missing');
    });
    if (merge) return { type: 'merge' };
    // Don't rely on REBASE_HEAD: git leaves it behind after `rebase --continue`
    // succeeds, which would falsely report a rebase as still in progress. The
    // canonical marker is the rebase state directory.
    const gitDir = this.gitDir();
    // `git am` keeps its state in rebase-apply too, marked by an `applying`
    // file; continuing or aborting it with `rebase` would fail.
    if (existsSync(join(gitDir, 'rebase-apply', 'applying'))) return { type: 'am' };
    if (existsSync(join(gitDir, 'rebase-merge')) || existsSync(join(gitDir, 'rebase-apply'))) {
      return { type: 'rebase' };
    }
    if (cherryPick) return { type: 'cherry-pick' };
    if (revert) return { type: 'revert' };
    if (existsSync(join(gitDir, 'SQUASH_MSG'))) return { type: 'squash' };
    return { type: null };
  }

  async continueOperation(): Promise<void> {
    // Mark the conflicted (unmerged) files as resolved before continuing, and
    // only those: `add -A` would also sweep unrelated edits and untracked
    // files into the merge/rebase/cherry-pick commit. -A within the pathspec
    // records a "deleted by us/them" resolution where the file is gone;
    // :(literal) stops a name like `a*.txt` from matching as a glob.
    const conflicted = await this.getConflictFiles();
    if (conflicted.length > 0) {
      await this.exec(['add', '-A', '--', ...conflicted.map(f => `:(literal)${f}`)]);
    }
    const state = await this.getOperationState();
    switch (state.type) {
      case 'merge': await this.exec(['commit', '--no-edit']); break;
      case 'squash': await this.exec(['commit', '--no-edit']); break;
      case 'rebase': await this.exec(['rebase', '--continue']); break;
      case 'am': await this.exec(['am', '--continue']); break;
      case 'cherry-pick': await this.exec(['cherry-pick', '--continue']); break;
      case 'revert': await this.exec(['revert', '--continue']); break;
    }
  }

  async abortOperation(): Promise<void> {
    const state = await this.getOperationState();
    switch (state.type) {
      case 'merge': await this.abortMerge(); break;
      // git has no `merge --squash --abort`. `reset --merge` drops what the
      // squash staged and its SQUASH_MSG, like `merge --abort` does, while
      // keeping unrelated local edits that `reset --hard` would destroy.
      case 'squash': await this.exec(['reset', '--merge', 'HEAD']); break;
      case 'rebase': await this.abortRebase(); break;
      case 'am': await this.exec(['am', '--abort']); break;
      case 'cherry-pick': await this.exec(['cherry-pick', '--abort']); break;
      case 'revert': await this.exec(['revert', '--abort']); break;
    }
  }

  // --- Stash, Cherry-pick, Revert, Tags ---

  async stashSave(message?: string, includeUntracked?: boolean, keepIndex?: boolean): Promise<void> {
    const args = ['stash', 'push'];
    if (message) {
      args.push('-m', message);
    }
    if (includeUntracked) {
      args.push('--include-untracked');
    }
    if (keepIndex) {
      args.push('--keep-index');
    }
    await this.exec(args);
  }

  /** The commit at stash@{0}, or null without stashes. Read fresh (not
   *  deduped with a list already in flight) so it can tell whether a
   *  `stash push` just made one. */
  async stashTop(): Promise<string | null> {
    const out = await this.exec(['rev-parse', '-q', '--verify', 'refs/stash'], { silent: true }).catch(() => '');
    return out.trim() || null;
  }

  /** `stash@{index}`, after checking that the index from the webview is a non-negative integer. */
  private stashRef(index: number): string {
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid stash index');
    return `stash@{${index}}`;
  }

  async stashApply(index: number): Promise<void> {
    await this.exec(['stash', 'apply', this.stashRef(index)]);
  }

  async stashPop(index: number): Promise<void> {
    await this.exec(['stash', 'pop', this.stashRef(index)]);
  }

  async stashDrop(index: number): Promise<void> {
    await this.exec(['stash', 'drop', this.stashRef(index)]);
  }

  async stashRestoreFiles(index: number, paths: string[]): Promise<void> {
    const ref = this.stashRef(index);
    if (!paths || paths.length === 0) throw new Error('No paths to restore');
    for (const p of paths) {
      this.assertSafePath(p, 'stash restore');
    }
    // The stash commit's tree holds only tracked files; files stashed with
    // --include-untracked live in its third parent, so each path is restored
    // from whichever of the two holds it (a folder may need both).
    const untrackedRef = `${ref}^3`;
    const filesIn = async (treeish: string): Promise<string[]> =>
      (await this.exec(['ls-tree', '-r', '-z', '--name-only', treeish, '--', ...paths], { silent: true }))
        .split('\0').filter(Boolean);
    const hasUntracked = await this.exec(['rev-parse', '-q', '--verify', untrackedRef], { silent: true })
      .then(() => true, () => false);
    const [tracked, untracked] = await Promise.all([filesIn(ref), hasUntracked ? filesIn(untrackedRef) : Promise.resolve([])]);
    const holds = (files: string[], p: string) => {
      const dir = p.replace(/\/+$/, '');
      return files.some(f => f === dir || f.startsWith(dir + '/'));
    };
    // A path in neither tree still goes to the tracked restore, so git reports it.
    const fromStash = paths.filter(p => holds(tracked, p) || !holds(untracked, p));
    if (fromStash.length > 0) await this.exec(['restore', `--source=${ref}`, '--', ...fromStash]);
    if (untracked.length > 0) await this.exec(['restore', `--source=${untrackedRef}`, '--', ...untracked.map(f => `:(literal)${f}`)]);
  }

  async cherryPick(hashes: string | string[], options?: { noCommit?: boolean }): Promise<void> {
    const list = Array.isArray(hashes) ? hashes : [hashes];
    for (const hash of list) {
      this.assertSafeRef(hash, 'cherry-pick');
    }
    const args = ['cherry-pick'];
    if (options?.noCommit) {
      args.push('--no-commit');
    }
    // git refuses to pick a merge commit unless a mainline is chosen; apply it
    // relative to its first parent, the same parent the conflict predictor
    // (`${commit}^`) and merge diffs use (#99). -m applies to the whole
    // sequence, and git (2.21+) accepts it on non-merge commits too, so a
    // mixed selection works. Pure non-merge picks keep the plain command.
    if (await this.anyMergeCommit(list)) {
      args.push('-m', '1');
    }
    // git applies the listed commits in order, so callers pass them oldest→newest.
    args.push(...list);
    await this.exec(args);
  }

  async revert(hash: string, options?: { noCommit?: boolean }): Promise<void> {
    this.assertSafeRef(hash, 'revert');
    const args = ['revert'];
    if (options?.noCommit) {
      args.push('--no-commit');
    }
    // `git revert` refuses merge commits unless a mainline is chosen. Undoing
    // the merge relative to its first parent is the standard semantics (the
    // same parent the conflict predictor and merge diffs use). Non-merge
    // commits must not get -m: git rejects a mainline on them.
    const parents = await this.commitParents(hash);
    if (parents.length > 1) {
      args.push('-m', '1');
    }
    args.push(hash);
    await this.exec(args);
  }

  async commitFixup(hash: string): Promise<void> {
    this.assertSafeRef(hash, 'commit');
    await this.exec(['commit', '--fixup', hash]);
  }

  async commitSquash(hash: string): Promise<void> {
    this.assertSafeRef(hash, 'commit');
    await this.exec(['commit', '--squash', hash]);
  }

  /**
   * Records an `amend!` marker for `hash` — what `git commit --fixup=amend:<hash>`
   * makes, minus the editor: `amend! <target subject>`, a blank line, then the
   * new message. `rebase --autosquash` folds it in as `fixup -C`. With nothing
   * staged it is a message-only marker (git's `--fixup=reword:`).
   */
  async commitAmendFixup(hash: string, message: string): Promise<void> {
    this.assertSafeRef(hash, 'commit');
    const newMessage = message.trim();
    if (!newMessage) throw new Error('Commit message must not be empty');
    const [subjectRaw, stagedRaw] = await Promise.all([
      this.exec(['log', '-1', '--format=%s', hash]),
      this.exec(['diff', '--cached', '--name-only']),
    ]);
    const subject = subjectRaw.trim();
    // `amend! ` with nothing after it is not a marker git (or our rebase
    // editor) recognises, so the commit would never fold into its target.
    if (!subject) throw new Error('Target commit has no subject to amend');
    const staged = stagedRaw.trim() !== '';
    // --cleanup=whitespace keeps lines starting with `#` (e.g. issue refs),
    // which the default cleanup would strip as comments.
    await this.exec(
      ['commit', '--cleanup=whitespace', ...(staged ? [] : ['--allow-empty']), '-F', '-'],
      { stdin: `amend! ${subject}\n\n${newMessage}\n` },
    );
  }

  async createTag(name: string, ref?: string, message?: string): Promise<void> {
    this.assertSafeRef(name, 'tag');
    if (ref) this.assertSafeRef(ref, 'tag');
    const args = ['tag'];
    if (message) {
      args.push('-a', name, '-m', message);
    } else {
      args.push(name);
    }
    if (ref) {
      args.push(ref);
    }
    await this.exec(args);
  }

  async deleteTag(name: string): Promise<void> {
    this.assertSafeRef(name, 'tag -d');
    await this.exec(['tag', '-d', name]);
  }

  // --- Search ---

  async searchCommits(query: string, options?: { author?: string; after?: string; before?: string; limit?: number }): Promise<Commit[]> {
    // Defense-in-depth: reject control characters that could inject extra git
    // arguments. spawn() with explicit argv already prevents shell injection,
    // but a newline inside --grep=... lets a single user value carry multiple
    // tokens once git's own argv parser splits on whitespace in some configs.
    const reject = (v: string) => { throw new GitError(`Invalid search input: ${v}`, null, ['log']); };
    // Reject ASCII control chars (newline, CR, NUL, etc.). Spaces and printable
    // punctuation are legitimate in user queries.
    for (const v of [query, options?.author, options?.after, options?.before]) {
      if (v && hasControlChars(v)) reject(v);
    }

    const args = [
      'log',
      `--format=${GitService.BASE_LOG_FORMAT}`,
      '--decorate=full',
      ...GitService.HISTORY_REFS,
      '--topo-order',
      `--max-count=${options?.limit ?? 200}`,
    ];

    // Plain substring match: the search box takes text, not a regex, and a
    // query like `[WIP` made git fail with "Unmatched [". Also applies to
    // --author.
    args.push('--fixed-strings');
    if (query) {
      args.push(`--grep=${query}`, '-i');
    }
    if (options?.author) {
      args.push(`--author=${options.author}`);
    }
    if (options?.after) {
      args.push(`--after=${options.after}`);
    }
    if (options?.before) {
      args.push(`--before=${options.before}`);
    }

    const [raw, remoteNames] = await Promise.all([this.exec(args), this.getRemoteNames()]);
    const commits = parseLog(raw, remoteNames);
    return commits;
  }

  async searchByFile(filePath: string, limit: number = 100): Promise<Commit[]> {
    this.assertSafePath(filePath, 'log');
    const args = [
      'log',
      `--format=${GitService.BASE_LOG_FORMAT}`,
      '--decorate=full',
      ...GitService.HISTORY_REFS,
      // Keep the file's history from before a rename, as `git log --follow`
      // does; the search takes a single path, which --follow requires.
      '--follow',
      `--max-count=${limit}`,
      '--',
      filePath,
    ];
    const [raw, remoteNames] = await Promise.all([this.exec(args), this.getRemoteNames()]);
    const commits = parseLog(raw, remoteNames);
    return commits;
  }

  async searchByHash(hash: string): Promise<Commit | null> {
    try {
      this.assertSafeRef(hash, 'log');
      const args = [
        'log',
        `--format=${GitService.BASE_LOG_FORMAT}`,
        '--decorate=full',
        '-1',
        hash,
      ];
      const [raw, remoteNames] = await Promise.all([this.exec(args), this.getRemoteNames()]);
      const commits = parseLog(raw, remoteNames);
      return commits[0] ?? null;
    } catch (err) {
      logWarning('failed to get commit by hash', err);
      return null;
    }
  }

  // --- Bisect (see GitBisect) ---
  private bisectInstance: GitBisect | null = null;
  private get bisect(): GitBisect {
    // Calls go through `this` so a test that stubs exec on this instance reaches it.
    return this.bisectInstance ??= new GitBisect({
      exec: (args) => this.exec(args),
      assertSafeRef: (ref, context) => this.assertSafeRef(ref, context),
      gitDir: () => this.gitDir(),
    });
  }

  bisectStart(bad?: string, good?: string): Promise<string> { return this.bisect.start(bad, good); }
  bisectGood(ref?: string): Promise<string> { return this.bisect.mark('good', ref); }
  bisectBad(ref?: string): Promise<string> { return this.bisect.mark('bad', ref); }
  bisectSkip(): Promise<string> { return this.exec(['bisect', 'skip']); }
  bisectReset(): Promise<string> { return this.exec(['bisect', 'reset']); }
  bisectLog(): Promise<string> { return this.exec(['bisect', 'log']); }
  bisectStatus(): Promise<string | null> { return this.bisect.status(); }

  // --- Submodules ---

  async submoduleStatus(): Promise<Array<{ hash: string; path: string; status: string }>> {
    const raw = await this.exec(['submodule', 'status']);
    // Lines are `<state><sha> <path>[ (<describe>)]`. Not trimmed: a leading
    // space is the "clean" state. The path may hold spaces.
    return raw.split('\n').filter(line => line.trim()).map(line => {
      const match = line.match(/^([+ \-U])([0-9a-f]+) (.+?)(?: \([^()]*\))?$/);
      if (!match) { return { hash: '', path: line.trim(), status: '?' }; }
      return { hash: match[2], path: match[3], status: match[1] === ' ' ? 'clean' : match[1] === '+' ? 'modified' : match[1] === '-' ? 'uninitialized' : 'conflict' };
    });
  }

  async submoduleUpdate(init?: boolean): Promise<string> {
    const args = ['submodule', 'update'];
    if (init) { args.push('--init', '--recursive'); }
    return this.exec(args);
  }

  // --- Git LFS (see GitLfs) ---
  private lfsInstance: GitLfs | null = null;
  private get lfs(): GitLfs {
    // Calls go through `this` so a test that stubs exec on this instance reaches it.
    return this.lfsInstance ??= new GitLfs({
      exec: (args) => this.exec(args),
      assertSafePath: (file, context) => this.assertSafePath(file, context),
      warn: (message) => this.warn(message),
    });
  }

  lfsLsFiles(): Promise<Array<{ oid: string; path: string }>> { return this.lfs.lsFiles(); }
  lfsLock(file: string): Promise<string> { return this.lfs.lock(file); }
  lfsUnlock(file: string, force?: boolean): Promise<string> { return this.lfs.unlock(file, force); }
  resetLfsLocksBackoff(): void { this.lfs.resetLocksBackoff(); }
  lfsLocks(): Promise<Array<{ path: string; owner: string; id: string }>> { return this.lfs.locks(); }

  // --- Statistics ---

  /** Commits per author and per author-local weekday/hour, from one walk of all refs. */
  async stats(): Promise<RepoStats> {
    return aggregateStats(await this.exec(['log', ...GitService.HISTORY_REFS, '--no-merges', '--format=%aN%x00%aE%x00%aI']));
  }

  // --- Patch ---

  /**
   * `git format-patch` for one commit, as a latin1 string (one char per byte)
   * so the caller can write it back with `Buffer.from(patch, 'latin1')` and
   * keep file content in any encoding byte-exact (#101).
   */
  async formatPatch(hash: string, paths?: string[]): Promise<string> {
    this.assertSafeRef(hash, 'format-patch');
    // Standard a/ b/ prefixes whatever diff.noprefix / diff.mnemonicPrefix say, so
    // the patch applies with the usual `git am` / `git apply -p1`.
    const args = ['format-patch', '-1', hash, '--stdout', '--src-prefix=a/', '--dst-prefix=b/'];
    if (paths && paths.length > 0) {
      for (const p of paths) {
        this.assertSafePath(p, 'format-patch');
      }
      args.push('--', ...paths);
    }
    return this.exec(args, { decode: 'binary' });
  }

  // --- Git Flow (see GitFlow) ---
  private flowInstance: GitFlow | null = null;
  private get flow(): GitFlow {
    // Calls go through `this` so a test that stubs exec/branches on this
    // instance reaches them.
    return this.flowInstance ??= new GitFlow({
      exec: (args, options) => this.exec(args, options),
      assertSafeRef: (ref, context) => this.assertSafeRef(ref, context),
      branches: () => this.branches(),
    });
  }

  flowInit(options: FlowConfig): Promise<string> { return this.flow.init(options); }
  /** Start a flow branch: a feature name, or a release/hotfix version. */
  flowStart(type: FlowType, name: string): Promise<string> { return this.flow.start(type, name); }
  flowFinish(type: FlowType, name: string): Promise<string> { return this.flow.finish(type, name); }
  getFlowBranches(): Promise<FlowBranches> { return this.flow.branches(); }
  flowStatus(): Promise<{ installed: boolean; initialized: boolean; config: FlowConfig | null }> { return this.flow.status(); }

  // --- Worktree ---

  async worktreeList(): Promise<WorktreeInfo[]> {
    return this.dedupe('worktreeList', async () => {
      const raw = await this.exec(['worktree', 'list', '--porcelain']);
      return parseWorktreeList(raw);
    });
  }

  async worktreeAdd(worktreePath: string, branch?: string, newBranch?: string): Promise<void> {
    if (newBranch) { this.assertSafeRef(newBranch, 'worktree add'); }
    if (branch) { this.assertSafeRef(branch, 'worktree add'); }
    const args = ['worktree', 'add'];
    if (newBranch) {
      args.push('-b', newBranch);
    }
    this.assertSafeArgPath(worktreePath, 'worktree add');
    args.push(worktreePath);
    if (branch) {
      args.push(branch);
    }
    await this.exec(args);
  }

  async worktreeRemove(worktreePath: string, force?: boolean): Promise<void> {
    const args = ['worktree', 'remove'];
    if (force) { args.push('--force'); }
    this.assertSafeArgPath(worktreePath, 'worktree remove');
    args.push(worktreePath);
    await this.exec(args);
  }

  async worktreePrune(): Promise<void> {
    await this.exec(['worktree', 'prune']);
  }

  private abbrevLength: Promise<number> | null = null;

  /**
   * `hash` shortened the way git abbreviates it (`%h`, `rev-parse --short`):
   * `core.abbrev`, or by default a length that grows with the repository so
   * short hashes stay unique. The length is read once per repo.
   */
  async shortHash(hash: string): Promise<string> {
    this.abbrevLength ??= this.exec(['rev-parse', '--short', 'HEAD'], { silent: true })
      .then(out => { const n = out.trim().length; return n >= 4 && n <= 40 ? n : 7; })
      .catch(() => 7);
    return hash.slice(0, await this.abbrevLength);
  }

  // --- Tag Remote Operations ---

  async pushTag(name: string, remote?: string): Promise<string> {
    this.assertSafeRef(name, 'push refs/tags');
    const r = await this.pushRemoteOr(remote, 'push refs/tags');
    return this.execWithAuthRetry(['push', r, `refs/tags/${name}`], r);
  }

  async pushTagToAllRemotes(name: string): Promise<void> {
    this.assertSafeRef(name, 'push refs/tags');
    await this.onEveryRemote(r => this.execWithAuthRetry(['push', r, `refs/tags/${name}`], r), 'push tag to');
  }

  /**
   * Runs `run` for every remote, one after another. A failing remote doesn't
   * stop the rest: their errors are thrown together once all were tried, so
   * one bad remote can't block the others or hide their errors. `alreadyDone`
   * names failures that mean the remote is already in the wanted state.
   */
  private async onEveryRemote(
    run: (remote: string) => Promise<unknown>,
    action: string,
    alreadyDone?: (err: GitError) => boolean,
  ): Promise<void> {
    const errors: unknown[] = [];
    for (const r of await this.getRemoteNames()) {
      try {
        await run(r);
      } catch (err) {
        if (alreadyDone && err instanceof GitError && alreadyDone(err)) continue;
        errors.push(err);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, `Failed to ${action} ${errors.length} remotes`);
  }

  async pushAllTags(remote?: string): Promise<string> {
    const r = await this.pushRemoteOr(remote, 'push --tags');
    return this.execWithAuthRetry(['push', r, '--tags'], r);
  }

  async deleteRemoteBranch(name: string, remote?: string): Promise<string> {
    this.assertSafeRef(name, 'push --delete');
    const r = await this.pushRemoteOr(remote, 'push --delete');
    return this.execWithAuthRetry(['push', r, '--delete', name], r);
  }

  async deleteRemoteTag(name: string, remote?: string): Promise<string> {
    this.assertSafeRef(name, 'push :refs/tags');
    const r = await this.pushRemoteOr(remote, 'push :refs/tags');
    return this.execWithAuthRetry(['push', r, `:refs/tags/${name}`], r);
  }

  async deleteTagFromAllRemotes(name: string): Promise<void> {
    this.assertSafeRef(name, 'push :refs/tags');
    // A remote the tag was never pushed to answers "remote ref does not
    // exist": that is already the wanted end state.
    await this.onEveryRemote(
      r => this.execWithAuthRetry(['push', r, `:refs/tags/${name}`], r),
      'delete tag from',
      err => /remote ref does not exist/i.test(err.stderr),
    );
  }

  // --- Image at ref (binary-safe) ---

  async getImageBase64(ref: string, filePath: string): Promise<string> {
    this.assertSafeRef(ref, 'show');
    this.assertSafePath(filePath, 'show');
    // Silent: loading a picture for the diff view is not a command the user ran.
    return this.exec(['show', `${ref}:${filePath}`], {
      decode: 'base64',
      maxBufferBytes: MAX_IMAGE_BYTES,
      timeout: IMAGE_TIMEOUT_MS,
      silent: true,
    });
  }
}
