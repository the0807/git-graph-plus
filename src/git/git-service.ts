import { spawn } from 'child_process';
import { existsSync } from 'fs';
import { readFile, writeFile, unlink, stat } from 'fs/promises';
import { join } from 'path';
import { randomUUID } from 'crypto';
import { bufferStream, BufferOverflowError } from '../utils/buffer-stream';
import { getGitBinaryPath, getGitVersion, gitVersionAtLeast, type GitVersion } from './git-binary';
import { decodeContent, resolveFallbackEncoding } from './text-decoding';
import { resolveGitDirs } from '../services/file-watcher-helpers';
import { mapLimit } from '../utils/map-limit';
import { parseRemoteHost } from './commit-link-rules';

/** Default max bytes per stdout/stderr stream for a single git invocation.
 *  Picked to comfortably hold large log/diff output (e.g. `git log --all`
 *  over a 100k-commit repo with --format flags is ~tens of MB) while still
 *  preventing a pathological --no-pager binary blob from eating the whole
 *  extension host. Callers can override per-invocation via `maxBufferBytes`. */
const DEFAULT_MAX_BUFFER_BYTES = 256 * 1024 * 1024;

/** Largest file side whose full text rides along with a diff (for whole-file
 *  syntax highlighting). The webview stops highlighting whole files at a few
 *  thousand lines anyway, so bigger files are sent as hunks only instead of
 *  shipping megabytes over IPC. */
export const MAX_DIFF_CONTENT_BYTES = 2 * 1024 * 1024;

/** Max `git show` processes reading file contents for one diff at a time. */
const DIFF_CONTENT_CONCURRENCY = 8;

/** How long {@link GitService.lfsLocks} stays quiet after the lock server
 *  failed (e.g. a host without the LFS locking API) before asking again. */
export const LFS_LOCKS_RETRY_MS = 30 * 60 * 1000;
import { parseLog, parseStatusPorcelainZ, parseBranches, parseTags, parseRemotes, parseStashList, parseDiff, parseWorktreeList, parseLfsFiles, parseLfsLocks, mapSignatureStatus, parseBisectCulprit } from './git-parser';
import { buildReversePatch } from './patch-builder';
import { markUnreachable } from './reachability';
import type { Commit, BranchInfo, TagInfo, RemoteInfo, StashEntry, LogOptions, DiffData, WorktreeInfo, CommitSignature, HeadInfo, SignatureStatus, UserDetails, UserIdentity, UserConfigScope } from './types';

type GitFlowConfig = {
  productionBranch: string;
  developBranch: string;
  featurePrefix: string;
  releasePrefix: string;
  hotfixPrefix: string;
  versionTagPrefix: string;
};

type FileContentSource =
  | { kind: 'empty' }
  | { kind: 'ref'; ref: string }
  | { kind: 'index' }
  | { kind: 'working' };

type CommitFileDiffResult = {
  raw: string;
  parsed: DiffData[];
  oldSource: FileContentSource;
  newSource: FileContentSource;
};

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

export class GitError extends Error {
  constructor(
    public stderr: string,
    public exitCode: number | null,
    public args: string[],
    public stdout: string = ''
  ) {
    super(`git ${args.join(' ')} failed (exit ${exitCode}): ${stderr.trim()}`);
    this.name = 'GitError';
  }
}

/**
 * Bin an ISO-8601 timestamp (`%aI` from `git log`) by the *author's* local
 * weekday and hour, not the host's. `new Date(iso).getDay()/getHours()` would
 * convert into the machine's timezone — a 10am Seoul commit would land in
 * "evening" for someone running the extension in San Francisco. The ISO string
 * already encodes the wall-clock time and offset, so the easy fix is to parse
 * the date components directly.
 */
export function binCommitTime(iso: string): { weekday: number; hour: number } | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const [, y, mo, day, h] = m;
  const year = parseInt(y, 10);
  const month = parseInt(mo, 10);
  const date = parseInt(day, 10);
  const hour = parseInt(h, 10);
  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(date) || Number.isNaN(hour)) return null;
  // Day-of-week is independent of timezone if we treat the components as UTC,
  // because the same calendar date (Y/M/D in the author's zone) always has the
  // same day-of-week regardless of the offset.
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
  return { weekday, hour };
}

export class GitService {
  private activityLog: Array<{ command: string; timestamp: string; success: boolean; duration: number }> = [];
  private cachedRemoteNames: string[] | null = null;
  private remoteNamesCacheTime = 0;
  private pendingRemoteNames: Promise<string[]> | null = null;
  private extraEnv: Record<string, string> = {};
  // Default per-command timeout (ms). Callers can override per call via the
  // `timeout` option; this is the fallback used when they don't. Configurable
  // via the `gitGraphPlus.timeout` setting so large repos can extend it.
  private defaultTimeoutMs = 60000;
  /** Decoder label for file content that isn't valid UTF-8 (#101); null = UTF-8 only. */
  private fallbackEncoding: string | null = null;
  private warningHandler: ((message: string) => void) | null = null;
  /** Epoch ms before which `lfsLocks` skips the server; 0 = ask now. */
  private lfsLocksRetryAt = 0;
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

  private warn(message: string): void {
    console.warn(`Git Graph+: ${message}`);
    try { this.warningHandler?.(message); } catch { /* never let a handler break a git call */ }
  }

  /**
   * Heuristic match against stderr fragments git emits when credentials are
   * missing or wrong. SSH-key failures (`Permission denied (publickey)`) are
   * intentionally excluded — VS Code's askpass can't resolve those, so a
   * retry would just fail again.
   */
  private isAuthError(err: unknown): boolean {
    if (!(err instanceof GitError)) return false;
    const text = `${err.stderr ?? ''}\n${err.message ?? ''}`.toLowerCase();
    return (
      text.includes('authentication failed') ||
      text.includes('could not read username') ||
      text.includes('could not read password') ||
      text.includes('terminal prompts disabled') ||
      text.includes('invalid username or password') ||
      text.includes('authentication required') ||
      text.includes('http basic: access denied')
    );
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
  async getEmptyTreeRef(): Promise<string> {
    const format = (await this.exec(['rev-parse', '--show-object-format'], { silent: true })).trim();
    return GitService.EMPTY_TREE[format] ?? GitService.EMPTY_TREE.sha1;
  }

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
            this.warn(`reflog dangling detection failed: ${err instanceof Error ? err.message : err}`);
          }
        }
      }

      return { entries, hasMore };
    } catch (err) {
      // Surface real failures so the user sees that the reflog tab didn't load
      // for a reason (bad ref, permission, missing HEAD), not just an empty list.
      this.warn(`failed to get reflog: ${err instanceof Error ? err.message : err}`);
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
      this.warn(`failed to get commit signature: ${err instanceof Error ? err.message : err}`);
      return { status: 'none' };
    }
  }

  /** Max hashes per `git log --no-walk` call, keeping the command line well
   *  under Windows' length limit. */
  private static readonly SIGNATURE_BATCH_SIZE = 100;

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
    for (let i = 0; i < unique.length; i += GitService.SIGNATURE_BATCH_SIZE) {
      const batch = unique.slice(i, i + GitService.SIGNATURE_BATCH_SIZE);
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
        // Console only, not warn(): that surfaces an error toast, and a missing
        // status just means no icon. The webview retries on the next refresh.
        console.warn('Git Graph+: failed to get signature statuses:', err instanceof Error ? err.message : err);
      }
    }
    return result;
  }

  /**
   * How stdout is turned into a string:
   * - `utf8` (default): git's own output (refs, log formats, porcelain).
   * - `content`: carries file bytes (diffs, `show <ref>:<file>`); decoded via
   *   {@link decodeContent} so non-UTF-8 files honour the fallback encoding.
   * - `binary`: latin1, one char per byte, for patches that are fed back to
   *   git and must round-trip byte-exact whatever the file's encoding.
   */
  private exec(args: string[], options?: { stdin?: string | Buffer; timeout?: number; silent?: boolean; maxBufferBytes?: number; decode?: 'utf8' | 'content' | 'binary' }): Promise<string> {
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
        env: this.spawnEnv(),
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

      proc.on('close', async (code) => {
        clearTimeout(timer);
        // If overflow already rejected, these awaits resolve to empty
        // buffers via the swallow below; the prior reject() wins.
        const [stdoutBuf, stderrBuf] = await Promise.all([
          stdoutP.catch(() => Buffer.alloc(0)),
          stderrP.catch(() => Buffer.alloc(0)),
        ]);
        // A timeout or overflow may have already settled while we awaited the
        // buffers; if so, don't log or resolve a second time.
        if (settled) return;
        settled = true;
        const stdout = options?.decode === 'content'
          ? decodeContent(stdoutBuf, this.fallbackEncoding)
          : stdoutBuf.toString(options?.decode === 'binary' ? 'latin1' : 'utf8');
        const stderr = stderrBuf.toString();
        recordActivity(code === 0);
        if (code === 0) {
          resolve(stdout);
        } else {
          reject(new GitError(stderr, code, args, stdout));
        }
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
   * Splice each stash in as its own row directly above its base commit, with
   * the stash badge as its only ref. Stashes whose base isn't in `commits`
   * are left out (#52). Mutates `commits`.
   */
  private async insertStashRows(commits: Commit[], stashes: StashEntry[], remoteNames: string[]): Promise<void> {
    if (stashes.length === 0) return;
    const stashHashes = stashes.map(s => s.hash).filter(Boolean) as string[];
    if (stashHashes.length > 0) {
      try {
        const stashRaw = await this.exec([
          'log', '--no-walk',
          `--format=${GitService.BASE_LOG_FORMAT}`,
          '--decorate=full',
          ...stashHashes,
        ]);
        const stashCommits = parseLog(stashRaw, remoteNames);
        const stashMap = new Map(stashes.map(s => [s.hash, s]));
        const commitHashIndex = new Map<string, number>();
        for (let i = 0; i < commits.length; i++) commitHashIndex.set(commits[i].hash, i);

        const insertions: Array<{ idx: number; commit: Commit }> = [];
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
            insertions.push({ idx: parentIdx, commit: sc });
          }
        }
        // Sort descending so earlier splices don't shift later indices
        insertions.sort((a, b) => b.idx - a.idx);
        for (const { idx, commit } of insertions) {
          commits.splice(idx, 0, commit);
        }
      } catch (err) { this.warn(`stash log error: ${err instanceof Error ? err.message : err}`); }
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
      // Include HEAD itself as a start point: in a detached HEAD the current
      // commit is reachable from no branch/tag, so the globs alone would omit
      // it entirely (issue #63).
      args.push('--glob=refs/heads', '--glob=refs/remotes', '--glob=refs/tags', 'HEAD');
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

    // Resolve stashes before running the log: their base commits may need to be
    // added as extra walk start points (below). stashList() is deduped/cached,
    // The uncommitted summary is independent of the walk, so start `git status`
    // now and let it run alongside the stash list and the log rather than after
    // them. It never rejects (failures become a warning). Pages past the first
    // don't show it.
    const uncommittedRow = options?.skip ? Promise.resolve(null) : this.uncommittedRow();
    // so awaiting it here doesn't add a round-trip versus the old Promise.all.
    const stashes = await this.stashList();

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

    // "Show reflog commits" (#64): every commit the HEAD/local-branch reflogs
    // remember becomes an extra start point, so pre-rebase/amend/reset copies
    // show up. Fed through --stdin: a long reflog would overflow the Windows
    // command-line limit as arguments.
    const reflogTips = unfiltered && options?.includeReflog ? await this.reflogTips() : [];
    if (reflogTips.length > 0) args.push('--stdin');

    // A selected branch can share its name with a working-tree path. Must come
    // after every revision option (including --stdin): anything past `--` is a path.
    args.push('--');

    const [raw, remoteNames] = await Promise.all([
      reflogTips.length > 0 ? this.exec(args, { stdin: reflogTips.join('\n') + '\n' }) : this.exec(args),
      this.getRemoteNames(),
    ]);
    const commits = parseLog(raw, remoteNames);

    // Insert stash commits into the graph as separate rows
    await this.insertStashRows(commits, stashes, remoteNames);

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
      console.warn('Git Graph+: commit-graph write skipped:', err instanceof Error ? err.message : err);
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
      this.warn(`failed to check uncommitted status: ${err instanceof Error ? err.message : err}`);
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
    const [raw, remoteNames, stashes] = await Promise.all([this.exec(args), this.getRemoteNames(), this.stashList()]);
    const commits = parseLog(raw, remoteNames);
    // Stashes based on commits in the slice show up attached, as in log().
    await this.insertStashRows(commits, stashes, remoteNames);
    return commits;
  }

  private async getRemoteNames(): Promise<string[]> {
    const now = Date.now();
    if (this.cachedRemoteNames && now - this.remoteNamesCacheTime < 30000) {
      return this.cachedRemoteNames;
    }
    // Dedupe concurrent callers: if a request is already in flight, await it
    // instead of spawning a duplicate `git remote` process.
    if (this.pendingRemoteNames) {
      return this.pendingRemoteNames;
    }
    const inflight = (async () => {
      try {
        const raw = await this.exec(['remote']);
        const names = raw.trim().split('\n').filter(Boolean);
        this.cachedRemoteNames = names;
        this.remoteNamesCacheTime = Date.now();
        return names;
      } catch (err) {
        this.warn(`failed to get remote names: ${err instanceof Error ? err.message : err}`);
        return [];
      } finally {
        this.pendingRemoteNames = null;
      }
    })();
    this.pendingRemoteNames = inflight;
    return inflight;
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
    const locals = new Set((await this.branches()).filter(b => !b.remote).map(b => b.name));
    try {
      const ref = (await this.exec(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])).trim();
      // ref looks like "origin/main"; strip the remote prefix.
      const slash = ref.indexOf('/');
      const name = slash >= 0 ? ref.slice(slash + 1) : ref;
      if (name && locals.has(name)) return name;
    } catch {
      // No origin/HEAD configured — fall through to local fallback.
    }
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
        console.warn('Git Graph+: failed to list stashes:', err instanceof Error ? err.message : err);
        return [];
      }
    });
  }

  // --- Diff ---

  async diff(options?: { file?: string; ref1?: string; ref2?: string }): Promise<DiffData[]> {
    const args = ['diff', '--no-color'];

    if (options?.ref1) {
      this.assertSafeRef(options.ref1, 'diff');
      args.push(options.ref1);
      if (options?.ref2) {
        this.assertSafeRef(options.ref2, 'diff');
        args.push(options.ref2);
      }
    }

    if (options?.file) {
      this.assertSafePath(options.file, 'diff');
      args.push('--', options.file);
    }

    const raw = await this.exec(args, { decode: 'content' });
    const parsed = parseDiff(raw, options?.file);
    if (options?.ref1 && options?.ref2) {
      return this.attachDiffContent(parsed, { kind: 'ref', ref: options.ref1 }, { kind: 'ref', ref: options.ref2 });
    }
    if (options?.ref1) {
      return this.attachDiffContent(parsed, { kind: 'ref', ref: options.ref1 }, { kind: 'working' });
    }
    return this.attachDiffContent(parsed, { kind: 'index' }, { kind: 'working' });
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

  async getUncommittedFileDiff(file: string, staged: boolean): Promise<DiffData | null> {
    this.assertSafePath(file, 'diff');
    if (staged) {
      const raw = await this.exec(['diff', '--no-color', '--cached', '--', file], { decode: 'content' }).catch(() => '');
      const parsed = await this.attachDiffContent(parseDiff(raw, file), { kind: 'ref', ref: 'HEAD' }, { kind: 'index' });
      return parsed[0] ?? null;
    }
    const isTracked = await this.exec(['ls-files', '--error-unmatch', '--', file]).then(() => true).catch(() => false);
    if (!isTracked) {
      // --no-index exits with code 1 when differences found (normal); stdout has the diff
      const raw = await this.exec(['diff', '--no-color', '--no-index', '--', '/dev/null', file], { decode: 'content' })
        .catch(err => (err instanceof GitError && err.exitCode === 1) ? err.stdout : '');
      const parsed = await this.attachDiffContent(parseDiff(raw, file), { kind: 'empty' }, { kind: 'working' });
      return parsed[0] ?? null;
    }
    const raw = await this.exec(['diff', '--no-color', '--', file], { decode: 'content' }).catch(() => '');
    const parsed = await this.attachDiffContent(parseDiff(raw, file), { kind: 'index' }, { kind: 'working' });
    return parsed[0] ?? null;
  }

  /** File text for one side of a diff; null when it is larger than
   *  {@link MAX_DIFF_CONTENT_BYTES} (the diff is then sent without content). */
  private async readFileContent(source: FileContentSource, file: string): Promise<string | null> {
    this.assertSafePath(file, 'read file content');
    try {
      if (source.kind === 'empty') return '';
      if (source.kind === 'working') {
        const full = join(this.repoPath, file);
        if ((await stat(full)).size > MAX_DIFF_CONTENT_BYTES) return null;
        return decodeContent(await readFile(full), this.fallbackEncoding);
      }
      const spec = source.kind === 'index' ? `:${file}` : `${source.ref}:${file}`;
      if (source.kind === 'ref') this.assertSafeRef(source.ref, 'read file content');
      return await this.exec(['show', spec], { silent: true, decode: 'content', maxBufferBytes: MAX_DIFF_CONTENT_BYTES });
    } catch (err) {
      if (err instanceof GitError && err.exitCode === null && / exceeded \d+ bytes$/.test(err.stderr)) return null;
      // Added/deleted/renamed files may be absent on one side. Treat that side as
      // empty so full-file tokenization can still map the present side accurately.
      return '';
    }
  }

  private async attachDiffContent(
    diffs: DiffData[],
    oldSource: FileContentSource,
    newSource: FileContentSource,
  ): Promise<DiffData[]> {
    // Bounded: a diff over thousands of files would otherwise spawn two
    // `git show` processes per file all at once.
    return mapLimit(diffs, DIFF_CONTENT_CONCURRENCY, async diff => {
      if (diff.isBinary) return diff;
      const oldPath = diff.oldFile ?? diff.file;
      const newPath = diff.newFile ?? diff.file;
      const [oldText, newText] = await Promise.all([
        this.readFileContent(oldSource, oldPath),
        this.readFileContent(newSource, newPath),
      ]);
      if (oldText === null || newText === null) return diff;
      return {
        ...diff,
        content: { oldText, newText, oldPath, newPath },
      };
    });
  }

  private parseNameStatus(raw: string): Array<{ path: string; status: string; oldPath?: string }> {
    return raw.trim().split('\n').filter(Boolean).map(line => {
      const parts = line.split('\t');
      const status = parts[0].charAt(0);
      // Renames/copies: `Rxxx\told\tnew` — expose the new path and old path.
      if ((status === 'R' || status === 'C') && parts.length >= 3) {
        return { path: parts[parts.length - 1], status, oldPath: parts[1] };
      }
      return { path: parts.slice(1).join('\t'), status };
    });
  }

  async checkout(ref: string, options?: { force?: boolean; merge?: boolean }): Promise<void> {
    this.assertSafeRef(ref, 'checkout');
    const args = ['checkout'];
    if (options?.force) { args.push('--force'); }
    if (options?.merge) { args.push('--merge'); }
    args.push(ref);
    await this.exec(args);
  }

  async clean(directories = true, force = true): Promise<void> {
    const args = ['clean'];
    if (force) { args.push('-f'); }
    if (directories) { args.push('-d'); }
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

  async createAndCheckoutBranch(name: string, startPoint?: string, options?: { merge?: boolean }): Promise<void> {
    this.assertSafeRef(name, 'checkout -b');
    const args = ['checkout'];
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

  /** Tagged result so callers can distinguish "old git doesn't accept
   *  --merge-base" (one-time capability probe, permanent fallback) from
   *  "this particular call failed with a bad ref / missing object"
   *  (transient, must not poison the capability flag). */
  private async mergeTreeCheck(ours: string, theirs: string, mergeBase?: string): Promise<
    | { kind: 'ok'; value: { hasConflict: boolean; files: string[]; tree?: string } }
    | { kind: 'unknown-option' }
    | { kind: 'error' }
  > {
    const args = mergeBase
      ? ['merge-tree', '--write-tree', `--merge-base=${mergeBase}`, ours, theirs]
      : ['merge-tree', '--write-tree', ours, theirs];

    // Run through exec() rather than a hand-rolled spawn so we inherit its
    // Buffer.concat (no UTF-8 split across chunks when reading conflicted
    // non-ASCII paths), core.quotePath=false (literal paths), extraEnv (proxy/
    // SSH), and memory cap. merge-tree exits non-zero on conflict/error, which
    // exec surfaces as a GitError carrying stdout/stderr/exitCode.
    let stdout: string;
    let stderr = '';
    let code: number | null = 0;
    try {
      stdout = await this.exec(args, { silent: true, timeout: 15000 });
    } catch (err) {
      if (!(err instanceof GitError)) return { kind: 'error' };
      stdout = err.stdout;
      stderr = err.stderr;
      code = err.exitCode;
    }

    // merge-tree --write-tree output (no -z) is:
    //   <tree OID>
    //   <conflicted file info>   (one "<mode> <oid> <stage>\t<path>" per
    //                             conflicted index entry; empty when clean)
    //   <blank line>
    //   <informational messages> ("CONFLICT (...)" prose, "Auto-merging …")
    const lines = stdout.split('\n');
    const firstLine = lines[0]?.trim();
    // The first line is the merged tree OID (present on both clean and
    // conflicted merges). Callers chain it as the `ours` of the next probe
    // to simulate a sequential rebase.
    const tree = firstLine && /^[0-9a-f]{7,64}$/.test(firstLine) ? firstLine : undefined;
    if (code === 0) {
      return { kind: 'ok', value: { hasConflict: false, files: [], tree } };
    }
    if (stderr.includes('unknown option') || stderr.includes('unrecognized argument')) {
      return { kind: 'unknown-option' };
    }
    // git merge-tree exits 1 on a real conflict (with the file-info section
    // populated) and ~128 on an error like a bad ref / missing object.
    // Treating every non-zero exit as conflict produced phantom
    // "0 conflicting files" banners; gate on real conflict output.
    //
    // Read the conflicting paths from the structured file-info section
    // rather than the prose "CONFLICT (...)" lines: the prose wording
    // varies by conflict type (content / modify-delete / rename / …), so
    // scraping it mis-parsed everything except plain content conflicts
    // (e.g. a modify/delete line yielded the commit hash, not the path).
    const files: string[] = [];
    const seen = new Set<string>();
    for (let i = 1; i < lines.length; i++) {
      if (lines[i] === '') break; // blank line terminates the file-info section
      const m = lines[i].match(/^[0-7]{6} [0-9a-f]+ [1-3]\t(.+)$/);
      if (m && !seen.has(m[1])) { seen.add(m[1]); files.push(m[1]); }
    }
    const hasConflictMsg = stdout.includes('CONFLICT');
    if (code === 1 && (files.length > 0 || hasConflictMsg)) {
      // files may be empty if a conflict was signaled but left no index
      // entries (unusual) — still surface the conflict.
      return { kind: 'ok', value: { hasConflict: true, files, tree } };
    }
    // Anything else is a transient error (invalid ref, missing object, OOM).
    return { kind: 'error' };
  }

  async predictConflicts(ours: string, theirs: string, mergeBase?: string): Promise<{ hasConflict: boolean; files: string[] }> {
    this.assertSafeRef(ours, 'merge-tree');
    this.assertSafeRef(theirs, 'merge-tree');
    if (mergeBase) this.assertSafeRef(mergeBase, 'merge-tree');

    if (mergeBase && this.mergeBaseSupported !== false) {
      const result = await this.mergeTreeCheck(ours, theirs, mergeBase);
      if (result.kind === 'ok') {
        this.mergeBaseSupported = true;
        return { hasConflict: result.value.hasConflict, files: result.value.files };
      }
      if (result.kind === 'unknown-option') {
        // Old git (<2.40) — permanently fall back to the no-mergeBase form
        // for the lifetime of this service.
        this.mergeBaseSupported = false;
      }
      // For 'error' (bad ref / missing object / timeout) leave the flag
      // alone and let the no-mergeBase fallback try; one transient failure
      // must not disable per-commit isolation forever.
    }
    const fallback = await this.mergeTreeCheck(ours, theirs);
    return fallback.kind === 'ok'
      ? { hasConflict: fallback.value.hasConflict, files: fallback.value.files }
      : { hasConflict: false, files: [] };
  }

  private mergeBaseSupported: boolean | null = null;

  async predictRebaseConflicts(branch: string, onto: string): Promise<{ hasConflict: boolean; files: string[]; truncated?: boolean }> {
    this.assertSafeRef(branch, 'merge-tree');
    this.assertSafeRef(onto, 'merge-tree');

    const noPrediction = { hasConflict: false, files: [] };

    let mergeBase: string;
    try {
      mergeBase = (await this.exec(['merge-base', onto, branch], { silent: true })).trim();
    } catch {
      const r = await this.mergeTreeCheck(onto, branch);
      return r.kind === 'ok' ? r.value : noPrediction;
    }

    let commitList: string[];
    try {
      commitList = (await this.exec(['log', '--format=%H', '--reverse', `${mergeBase}..${branch}`], { silent: true }))
        .split('\n').filter(Boolean);
    } catch {
      const r = await this.mergeTreeCheck(onto, branch);
      return r.kind === 'ok' ? r.value : noPrediction;
    }

    if (commitList.length === 0) return { hasConflict: false, files: [] };

    // Cap the per-commit conflict probe at 20 to keep the preview responsive.
    // Surface `truncated` so the UI can tell the user the prediction only
    // covers the first 20 commits instead of silently under-reporting.
    const PROBE_LIMIT = 20;
    const truncated = commitList.length > PROBE_LIMIT;
    const commits = commitList.slice(0, PROBE_LIMIT);

    return this.predictSequentialConflicts(onto, commits, truncated);
  }

  /**
   * Predicts conflicts for cherry-picking `commits` (oldest→newest) onto HEAD,
   * replaying them in order the way `git cherry-pick a b c` applies them, so a
   * commit that builds on an earlier selected one isn't flagged. Probes at most
   * 20 commits (`truncated` says so).
   */
  async predictCherryPickConflicts(commits: string[]): Promise<{ hasConflict: boolean; files: string[]; truncated?: boolean }> {
    for (const c of commits) this.assertSafeRef(c, 'merge-tree');
    if (commits.length === 0) return { hasConflict: false, files: [] };
    const PROBE_LIMIT = 20;
    return this.predictSequentialConflicts('HEAD', commits.slice(0, PROBE_LIMIT), commits.length > PROBE_LIMIT);
  }

  /** Replays `commits` onto `onto` one by one with merge-tree and reports the
   *  first conflicting commit's files. Shared by rebase and cherry-pick. */
  private async predictSequentialConflicts(onto: string, commits: string[], truncated: boolean): Promise<{ hasConflict: boolean; files: string[]; truncated?: boolean }> {
    // Replay each commit sequentially onto an accumulating tree, mirroring how
    // a real rebase applies commits one after another. The key is *chaining*:
    // merge-tree --write-tree prints the merged tree OID, which we feed as the
    // `ours` of the next probe. That lets a commit see the files introduced by
    // earlier commits on the same branch. Probing every commit against the
    // original `onto` (the previous implementation) produced phantom conflicts
    // for the common "add a file in one commit, edit it in the next" pattern —
    // the editing commit looked like a modify/delete against an `onto` that
    // never had the file. Like a real rebase, we stop at the first conflicting
    // commit: once a step conflicts there is no resolved tree to chain from, so
    // we report that commit's files and surface the conflict.
    let ours = onto;
    for (const commit of commits) {
      if (this.mergeBaseSupported !== false) {
        const result = await this.mergeTreeCheck(ours, commit, `${commit}^`);
        if (result.kind === 'unknown-option') {
          // Old git (<2.40): no --merge-base, so the isolation/chaining form
          // is unavailable. Switch to the cumulative fallback for good.
          this.mergeBaseSupported = false;
        } else if (result.kind === 'ok') {
          this.mergeBaseSupported = true;
          if (result.value.hasConflict) {
            return { hasConflict: true, files: result.value.files, truncated };
          }
          if (result.value.tree) {
            ours = result.value.tree;
            continue;
          }
          // No tree OID to chain (unexpected on 2.40+) — fall through to the
          // cumulative probe so we don't silently skip this commit.
        }
        // 'error': fall through to the cumulative fallback for this commit only.
      }
      // Old git / fallback: cumulative merge-base..commit diff against the
      // original `onto`. We can't chain trees here (a bare tree has no history
      // for git to derive a merge base from), so this keeps the legacy, over-
      // reporting behavior — acceptable for the rare pre-2.40 git.
      const result = await this.mergeTreeCheck(onto, commit);
      if (result.kind === 'ok' && result.value.hasConflict) {
        return { hasConflict: true, files: result.value.files, truncated };
      }
    }

    return { hasConflict: false, files: [], truncated };
  }

  async merge(branch: string, options?: { noFf?: boolean; ffOnly?: boolean; squash?: boolean }): Promise<void> {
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
      await this.exec(['commit', '--no-edit']);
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

  /** Diff between two refs; `paths` narrows it to those files (pass a
   *  rename's old and new path together so git still pairs them). */
  async diffCommits(ref1: string, ref2: string, paths?: string[]): Promise<DiffData[]> {
    this.assertSafeRef(ref1, 'diff');
    this.assertSafeRef(ref2, 'diff');
    const args = ['diff', '--no-color', ref1, ref2];
    if (paths?.length) {
      for (const p of paths) this.assertSafePath(p, 'diff');
      args.push('--', ...paths);
    }
    const raw = await this.exec(args, { decode: 'content' });
    return this.attachDiffContent(parseDiff(raw), { kind: 'ref', ref: ref1 }, { kind: 'ref', ref: ref2 });
  }

  async diffFiles(ref1: string, ref2?: string): Promise<Array<{ path: string; status: string; oldPath?: string }>> {
    this.assertSafeRef(ref1, 'diff');
    if (ref2) this.assertSafeRef(ref2, 'diff');
    const args = ['diff', '--name-status'];
    args.push(ref1);
    if (ref2) args.push(ref2);
    const raw = await this.exec(args);
    return this.parseNameStatus(raw);
  }

  private async commitParents(hash: string): Promise<string[]> {
    try {
      const raw = await this.exec(['log', '-1', '--format=%P', hash], { silent: true });
      return raw.trim().split(/\s+/).filter(Boolean);
    } catch {
      return [];
    }
  }

  private mergeNameStatus(
    lists: Array<Array<{ path: string; status: string; oldPath?: string }>>,
  ): Array<{ path: string; status: string; oldPath?: string }> {
    const priority: Record<string, number> = { R: 5, C: 4, A: 3, D: 2, M: 1 };
    const merged = new Map<string, { path: string; status: string; oldPath?: string }>();
    for (const entries of lists) {
      for (const e of entries) {
        const existing = merged.get(e.path);
        if (!existing || (priority[e.status] ?? 0) > (priority[existing.status] ?? 0)) {
          merged.set(e.path, e);
        }
      }
    }
    return Array.from(merged.values());
  }

  /**
   * If `hash` is one of the repo's stashes, returns its parent hashes
   * (parent 1 = base commit, parent 2 = index snapshot, parent 3 = untracked
   * snapshot when the stash was created with --include-untracked). Returns
   * null for ordinary commits.
   *
   * A stash is internally a merge commit, so the generic merge-diff path would
   * union the diff against every parent — including the untracked snapshot,
   * which is a parentless commit holding only the untracked files. Diffing the
   * stash against that snapshot reports nearly every tracked file as "added"
   * and the untracked files as "deleted" (issue #45). Callers special-case
   * stashes so the changes view shows only what the stash actually changed.
   */
  private async stashParents(hash: string): Promise<string[] | null> {
    const stashes = await this.stashList();
    const isStash = stashes.some(s =>
      s.hash && (s.hash === hash || s.hash.startsWith(hash) || hash.startsWith(s.hash)),
    );
    if (!isStash) return null;
    return this.commitParents(hash);
  }

  async showCommitFiles(hash: string): Promise<Array<{ path: string; status: string; oldPath?: string }>> {
    this.assertSafeRef(hash, 'show');

    const stashParents = await this.stashParents(hash);
    if (stashParents) {
      return this.showStashFiles(hash, stashParents);
    }

    const parents = await this.commitParents(hash);

    if (parents.length === 0) {
      // Root commit has no parent - --root compares against empty tree
      const raw = await this.exec(['diff-tree', '--no-commit-id', '--name-status', '-r', '--root', hash]);
      return this.parseNameStatus(raw);
    }

    // Single-parent and merge commits alike: diff against the first parent.
    // For a merge that is exactly what the merge brought into the branch it
    // landed on (a PR merge shows the PR's changes), matching `git show
    // --first-parent`, GitHub and other git GUIs. Diffing against every parent
    // and unioning the results would also list everything the target branch
    // gained since the fork point, none of which the merge introduced (#98).
    const raw = await this.exec(['diff', '--name-status', `${hash}^..${hash}`]);
    return this.parseNameStatus(raw);
  }

  /**
   * File list for a stash: tracked changes vs the base commit (first parent),
   * plus the untracked snapshot (third parent, when present) whose files are
   * all additions. See {@link stashParents} for why the generic path is wrong.
   */
  private async showStashFiles(
    hash: string,
    parents: string[],
  ): Promise<Array<{ path: string; status: string; oldPath?: string }>> {
    const lists: Array<Array<{ path: string; status: string; oldPath?: string }>> = [];

    this.assertSafeRef(parents[0], 'diff');
    const tracked = await this.exec(['diff', '--name-status', `${parents[0]}..${hash}`]);
    lists.push(this.parseNameStatus(tracked));

    if (parents.length >= 3) {
      this.assertSafeRef(parents[2], 'diff');
      const untracked = await this.exec(
        ['diff-tree', '--no-commit-id', '--name-status', '-r', '--root', parents[2]],
      );
      lists.push(this.parseNameStatus(untracked));
    }

    return this.mergeNameStatus(lists);
  }

  /**
   * Per-file revision pairs for opening a stash in VS Code's multi-diff editor
   * (#128). Each entry names the revision for the left (before) and right
   * (after) side as a concrete object name: the base commit for the left, the
   * stash itself for the right, and the untracked snapshot (third parent) for
   * an untracked file, which the stash commit's own tree doesn't hold. A side
   * where the file doesn't exist (added/deleted) uses the empty tree, the only
   * ref the built-in `git:` content provider renders as empty instead of
   * failing with "file not found".
   */
  async getStashDiffEntries(hash: string): Promise<Array<{
    path: string; status: string; oldPath?: string; leftRef: string; rightRef: string;
  }>> {
    this.assertSafeRef(hash, 'getStashDiffEntries');
    const parents = await this.commitParents(hash);
    if (parents.length === 0) throw new GitError(`Not a stash: ${hash}`, null, []);
    const [base, , untrackedSnapshot] = parents;
    this.assertSafeRef(base, 'getStashDiffEntries');
    const empty = await this.getEmptyTreeRef();

    const entries = this.parseNameStatus(
      await this.exec(['diff', '--name-status', `${base}..${hash}`]),
    ).map(f => ({
      ...f,
      leftRef: f.status === 'A' ? empty : base,
      rightRef: f.status === 'D' ? empty : hash,
    }));

    if (untrackedSnapshot) {
      this.assertSafeRef(untrackedSnapshot, 'getStashDiffEntries');
      const seen = new Set(entries.map(e => e.path));
      const untracked = this.parseNameStatus(await this.exec(
        ['diff-tree', '--no-commit-id', '--name-status', '-r', '--root', untrackedSnapshot],
      ));
      for (const f of untracked) {
        if (seen.has(f.path)) continue;
        entries.push({ path: f.path, status: 'A', leftRef: empty, rightRef: untrackedSnapshot });
      }
    }
    return entries;
  }

  async showCommitDiff(hash: string, file?: string): Promise<DiffData[]> {
    this.assertSafeRef(hash, 'show');
    if (file) this.assertSafePath(file, 'show');

    const stashParents = await this.stashParents(hash);
    if (stashParents) {
      return this.showStashDiff(hash, stashParents, file);
    }

    if (file) {
      const result = await this.commitFileDiff(hash, file);
      return this.attachDiffContent(result.parsed, result.oldSource, result.newSource);
    }

    // Overview (no specific file).
    const parents = await this.commitParents(hash);
    if (parents.length === 0) {
      // Root commit: diff against empty tree.
      const parsed = parseDiff(await this.exec(['show', '--no-color', '--format=', hash], { decode: 'content' }));
      return this.attachDiffContent(parsed, { kind: 'empty' }, { kind: 'ref', ref: hash });
    }
    // Single-parent commit, or merge overview (first-parent diff).
    const parsed = parseDiff(await this.exec(['diff', '--no-color', `${hash}^..${hash}`], { decode: 'content' }));
    return this.attachDiffContent(parsed, { kind: 'ref', ref: parents[0] }, { kind: 'ref', ref: hash });
  }

  /**
   * Diff for a single file in a commit, against the appropriate parent, returned
   * as both the raw unified text and its parsed form. Centralising the parent
   * selection here guarantees the displayed diff ({@link showCommitDiff}) and the
   * patch we reverse ({@link reverseCommitChanges}) can never pick different
   * parents.
   */
  private async commitFileDiff(hash: string, file: string, decode: 'content' | 'binary' = 'content'): Promise<CommitFileDiffResult> {
    this.assertSafeRef(hash, 'diff');
    this.assertSafePath(file, 'diff');
    const parents = await this.commitParents(hash);

    if (parents.length === 0) {
      // Root commit: diff against the empty tree.
      const raw = await this.exec(['show', '--no-color', '--format=', hash, '--', file], { decode });
      return { raw, parsed: parseDiff(raw), oldSource: { kind: 'empty' }, newSource: { kind: 'ref', ref: hash } };
    }

    // Merge commits use the first parent too, matching showCommitFiles and the
    // whole-commit overview, so the file list, its diffs and the reverse patch
    // all describe the same change (#98).
    const raw = await this.exec(['diff', '--no-color', `${hash}^..${hash}`, '--', file], { decode });
    return { raw, parsed: parseDiff(raw), oldSource: { kind: 'ref', ref: parents[0] }, newSource: { kind: 'ref', ref: hash } };
  }

  /**
   * Reverse-apply (undo) a commit's change to one file in the working tree.
   * With no selection, undoes the whole file's change; with a hunk index,
   * undoes that hunk; with line indices, undoes just those changed lines.
   * The result lands in the working tree (unstaged) so the user can review it.
   *
   * `hunkIndex`/`lineIndices` index the diff the way the webview rendered it
   * (see patch-builder / git-parser). Throws if there is nothing to reverse or
   * the patch doesn't apply cleanly (e.g. the working tree has diverged).
   */
  async reverseCommitChanges(
    hash: string,
    file: string,
    selection?: { hunkIndex?: number; lineIndices?: number[] },
  ): Promise<void> {
    this.assertSafeRef(hash, 'apply');
    this.assertSafePath(file, 'apply');

    // Read the diff as latin1 (one char per byte) and send it back the same way,
    // so the patch git applies is byte-identical to the file's real content
    // whatever its encoding (UTF-8, EUC-KR, ...). The hunk/line selection only
    // looks at diff structure, which is ASCII.
    const { raw } = await this.commitFileDiff(hash, file, 'binary');
    if (!raw.trim()) {
      throw new GitError(`No changes to reverse for ${file} in ${await this.shortHash(hash)}`, null, []);
    }

    const patch = selection && selection.hunkIndex !== undefined
      ? buildReversePatch(raw, selection.hunkIndex, selection.lineIndices)
      : raw;

    // --recount lets git fix up the line counts of our reconstructed hunks;
    // applying without --cached touches only the working tree.
    await this.exec(['apply', '--reverse', '--recount'], { stdin: Buffer.from(patch, 'latin1') });
  }

  /**
   * Diff for a stash: tracked changes vs the base commit (first parent), plus
   * the untracked snapshot (third parent, when present) shown as additions.
   * See {@link stashParents} for why the generic path is wrong.
   */
  private async showStashDiff(hash: string, parents: string[], file?: string): Promise<DiffData[]> {
    this.assertSafeRef(parents[0], 'diff');
    const trackedArgs = ['diff', '--no-color', `${parents[0]}..${hash}`];
    if (file) trackedArgs.push('--', file);
    const tracked = await this.attachDiffContent(
      parseDiff(await this.exec(trackedArgs, { decode: 'content' })),
      { kind: 'ref', ref: parents[0] },
      { kind: 'ref', ref: hash },
    );

    // A requested file that lives in the tracked diff needs no untracked lookup.
    if (file && tracked.length > 0) return tracked;

    let untracked: DiffData[] = [];
    if (parents.length >= 3) {
      this.assertSafeRef(parents[2], 'diff');
      const untrackedArgs = ['show', '--no-color', '--format=', parents[2]];
      if (file) untrackedArgs.push('--', file);
      untracked = await this.attachDiffContent(
        parseDiff(await this.exec(untrackedArgs, { decode: 'content' })),
        { kind: 'empty' },
        { kind: 'ref', ref: parents[2] },
      );
    }

    if (file) return untracked;
    return [...tracked, ...untracked];
  }

  // 3+ multi-select: union file list + per-commit diff sections. Every union file
  // has ≥1 section (it's in the union because some selected commit changed it),
  // so no file is left without a diff. `hashes` is newest-first; sections preserve
  // that order per file.
  async multiCommitSections(hashes: string[]): Promise<{
    files: Array<{ path: string; status: string; oldPath?: string }>;
    sections: Array<{ file: string; commit: string; diff: DiffData }>;
  }> {
    if (hashes.length === 0) throw new GitError('multiCommitSections requires at least one commit', null, []);
    for (const h of hashes) this.assertSafeRef(h, 'diff');
    const perCommit = await Promise.all(
      hashes.map(async commit => ({ commit, files: await this.showCommitFiles(commit) })),
    );
    const files = this.mergeNameStatus(perCommit.map(p => p.files));
    const sections: Array<{ file: string; commit: string; diff: DiffData }> = [];
    for (const { commit, files: cf } of perCommit) {
      const allDiffs = await this.showCommitDiff(commit);          // whole-commit diff, 1 git call
      const byFile = new Map(allDiffs.map(d => [d.file, d]));
      for (const f of cf) {
        let d = byFile.get(f.path);
        if (!d) {
          // Safety net: a file in the list that the whole-commit diff parse did
          // not key by the same path. Fetch that file's diff on its own.
          const perFile = await this.showCommitDiff(commit, f.path);
          d = perFile[0];
        }
        if (d) sections.push({ file: f.path, commit, diff: d });
      }
    }
    return { files, sections };
  }

  // --- Phase 4: Remote Management, Rebase ---

  async fetch(remote?: string, options?: { prune?: boolean }): Promise<string> {
    const args = ['fetch'];
    if (remote) {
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

  async pull(remote?: string, branch?: string, options?: { rebase?: boolean }): Promise<string> {
    const args = ['pull'];
    if (options?.rebase) {
      args.push('--rebase');
    }
    if (remote) {
      args.push(remote);
      if (branch) {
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
      args.push(remote);
      if (branch) {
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
  async pushCurrentBranch(options?: { force?: 'with-lease' | 'force' }): Promise<{ pushed: boolean; reason?: 'no-remote' }> {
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
    const remote = await this.defaultPushRemote();
    if (!remote) {
      return { pushed: false, reason: 'no-remote' };
    }
    await this.push(remote, current.name, { force: options?.force, setUpstream: true });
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
  async pushCommit(hash: string, remote?: string, options?: { force?: 'with-lease' | 'force' }): Promise<{ pushed: boolean; reason?: 'no-remote' }> {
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
      if (!fallback) return { pushed: false, reason: 'no-remote' };
      targetRemote = fallback;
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
  async publishBranch(name: string): Promise<{ pushed: boolean; reason?: 'no-remote' }> {
    this.assertSafeRef(name, 'push -u');
    const remote = await this.defaultPushRemote();
    if (!remote) {
      return { pushed: false, reason: 'no-remote' };
    }
    await this.push(remote, name, { setUpstream: true });
    return { pushed: true };
  }

  /**
   * The remote a plain `git push` would go to, in git's own order:
   * `branch.<current>.pushRemote`, `remote.pushDefault`,
   * `branch.<current>.remote`, then `origin`. Where git would give up (none of
   * those name a configured remote) the first remote is used, so a repo whose
   * only remote isn't called origin still works. Null when there are no remotes.
   */
  private async defaultPushRemote(): Promise<string | null> {
    const remotes = await this.getRemoteNames();
    if (remotes.length === 0) {
      return null;
    }
    const config = async (key: string) =>
      (await this.exec(['config', '--get', key], { silent: true }).catch(() => '')).trim();
    const branch = (await this.exec(['symbolic-ref', '--short', '-q', 'HEAD'], { silent: true }).catch(() => '')).trim();
    const candidates = [
      branch ? await config(`branch.${branch}.pushRemote`) : '',
      await config('remote.pushDefault'),
      branch ? await config(`branch.${branch}.remote`) : '',
      'origin',
    ];
    // A candidate may be a URL or '.' (the local repo); only a named remote counts.
    return candidates.find(c => c && remotes.includes(c)) ?? remotes[0];
  }

  /** `remote`, or the default push remote; throws when the repo has none. */
  private async pushRemoteOr(remote: string | undefined, context: string): Promise<string> {
    if (remote) {
      this.assertSafeRef(remote, context);
      return remote;
    }
    const r = await this.defaultPushRemote();
    if (!r) throw new GitError('No remote configured', null, []);
    return r;
  }

  async addRemote(name: string, url: string): Promise<void> {
    this.assertSafeRef(name, 'remote add');
    this.assertSafeRemoteUrl(url);
    await this.exec(['remote', 'add', name, url]);
    this.cachedRemoteNames = null;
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
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x1f\x7f]/.test(url)) {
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
    const rewritten = await this.getRemoteUrl(remote);
    try {
      const raw = await this.exec(['config', '--get-all', `remote.${remote}.url`]);
      const configured = raw.split('\n')[0]?.trim() ?? '';
      if (configured && parseRemoteHost(configured)) return configured;
    } catch {
      // No url key of its own: use what git resolved.
    }
    return rewritten;
  }

  async removeRemote(name: string): Promise<void> {
    this.assertSafeRef(name, 'remote remove');
    await this.exec(['remote', 'remove', name]);
    this.cachedRemoteNames = null;
  }

  /** Point an existing remote at a new URL (fetch and push both follow it,
   *  unless a separate pushurl is configured). */
  async setRemoteUrl(name: string, url: string): Promise<void> {
    this.assertSafeRef(name, 'remote set-url');
    this.assertSafeRemoteUrl(url);
    await this.exec(['remote', 'set-url', name, url]);
  }

  /** Reads `user.name` / `user.email` from the local and global scopes, plus
   *  the effective value git resolves for this repo. Unset keys are `null`. */
  async getUserDetails(): Promise<UserDetails> {
    const get = async (key: 'user.name' | 'user.email', scope?: UserConfigScope): Promise<string | null> => {
      try {
        const args = scope ? ['config', `--${scope}`, '--get', key] : ['config', '--get', key];
        const v = (await this.exec(args, { silent: true })).trim();
        return v || null;
      } catch {
        return null; // exit 1: key not set
      }
    };
    const read = async (scope?: UserConfigScope): Promise<UserIdentity> => {
      const [name, email] = await Promise.all([get('user.name', scope), get('user.email', scope)]);
      return { name, email };
    };
    const [local, global, effective] = await Promise.all([read('local'), read('global'), read()]);
    return { local, global, effective };
  }

  /** Writes `user.name` and `user.email` to the given scope. Both values are
   *  validated before anything is written, so a bad email can't leave the
   *  scope with only the name changed. */
  async setUserIdentity(scope: UserConfigScope, name: string, email: string): Promise<void> {
    const n = name.trim();
    const e = email.trim();
    this.assertSafeConfigValue(n, 'user.name');
    this.assertSafeConfigValue(e, 'user.email');
    await this.exec(['config', `--${scope}`, 'user.name', n]);
    await this.exec(['config', `--${scope}`, 'user.email', e]);
  }

  /** Removes `user.name` and `user.email` from the given scope. A key that is
   *  already unset is not an error (`git config --unset-all` exits 5). */
  async unsetUserIdentity(scope: UserConfigScope): Promise<void> {
    for (const key of ['user.name', 'user.email']) {
      try {
        await this.exec(['config', `--${scope}`, '--unset-all', key], { silent: true });
      } catch (err) {
        if (!(err instanceof GitError && err.exitCode === 5)) throw err;
      }
    }
  }

  /** Rejects config values git would misread (a leading `-` is parsed as an
   *  option even through spawn argv) or that make no sense as an identity. */
  private assertSafeConfigValue(value: string, key: string): void {
    if (value.length === 0) {
      throw new GitError(`${key} must not be empty`, null, []);
    }
    if (value.startsWith('-')) {
      throw new GitError(`${key} must not start with '-'`, null, []);
    }
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x1f\x7f]/.test(value)) {
      throw new GitError(`${key} contains control characters`, null, []);
    }
  }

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

  private shellEscapeForExec(s: string): string {
    return `'${s.replace(/'/g, "'\\''")}'`;
  }
  /** Build amend command for interactive rebase exec lines.
   *  Single-line → `git commit --amend --no-edit -m 'msg'`.
   *  Multi-line → `printf '%s\n' ... | git commit --amend -F -` (POSIX, no temp files). */
  private buildAmendCommand(message: string): string {
    return buildAmendCommandStr(message, s => this.shellEscapeForExec(s));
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
    todos: Array<{ action: string; hash: string; subject: string; message?: string }>,
    options?: { autostash?: boolean }
  ): Promise<void> {
    if (base !== null) this.assertSafeRef(base, 'rebase -i');
    const rebaseArgs = ['rebase', '-i', ...(options?.autostash ? ['--autostash'] : []), base ?? '--root'];
    // Validate inputs to prevent injection
    const validActions = ['pick', 'squash', 'fixup', 'reword', 'edit', 'drop'];
    for (const todo of todos) {
      if (!validActions.includes(todo.action)) {
        throw new GitError(`Invalid rebase action: ${todo.action}`, null, ['rebase', '-i']);
      }
      if (!/^[0-9a-f]+$/i.test(todo.hash)) {
        throw new GitError(`Invalid commit hash: ${todo.hash}`, null, ['rebase', '-i']);
      }
    }

    if (todos.length > 0 && (todos[0].action === 'squash' || todos[0].action === 'fixup')) {
      throw new GitError(
        'First rebase entry cannot be squash or fixup',
        null,
        ['rebase', '-i']
      );
    }

    const isSquashLike = (a: string) => a === 'squash' || a === 'fixup';
    const lines: string[] = [];
    let i = 0;

    while (i < todos.length) {
      const todo = todos[i];

      // Squash group: a non-squash target followed by one or more squash/fixup members.
      // Checked before the standalone reword path so that "reword + squash" honors the
      // user's typed final message instead of letting git's default-editor combine messages.
      const isGroupTarget =
        !isSquashLike(todo.action) &&
        i + 1 < todos.length &&
        isSquashLike(todos[i + 1].action);

      if (isGroupTarget) {
        // reword as a group target is equivalent to pick + amend, which we already do via exec below.
        const targetAction = todo.action === 'reword' ? 'pick' : todo.action;
        lines.push(`${targetAction} ${todo.hash}`);

        const finalMessage = (todo.message ?? todo.subject).trim();
        const messageChanged = finalMessage !== todo.subject.trim();
        const userWantsReword = todo.action === 'reword';
        i++;
        while (i < todos.length && isSquashLike(todos[i].action)) {
          lines.push(`${todos[i].action} ${todos[i].hash}`);
          i++;
        }
        // Force the final message when the user changed it OR explicitly chose reword on the target.
        // Without this, fixup-only groups would silently discard the user's edited message, and
        // squash groups would inherit git's default-editor combined message.
        if (finalMessage && (messageChanged || userWantsReword)) {
          lines.push(`exec ${this.buildAmendCommand(finalMessage)}`);
        }
        continue;
      }

      // Standalone reword (no squash/fixup following).
      if (todo.action === 'reword') {
        const msg = (todo.message ?? todo.subject).trim();
        lines.push(`pick ${todo.hash}`);
        if (msg) {
          lines.push(`exec ${this.buildAmendCommand(msg)}`);
        }
        i++;
        continue;
      }
      lines.push(`${todo.action} ${todo.hash}`);
      i++;
    }

    const todoContent = lines.join('\n') + '\n';
    const todoFile = join(this.gitDir(), `ghg-rebase-todo-${randomUUID()}`);

    try {
      await writeFile(todoFile, todoContent, 'utf-8');

      // Use cp/copy to overlay the rebase-todo with our prebuilt one. The path
      // is passed via env var rather than spliced into the command string so
      // that cmd.exe / sh expansion handles repo paths containing &, |, (, ),
      // ^, etc. safely without manual escaping.
      await new Promise<void>((resolve, reject) => {
        // Same environment as every other git call (askpass included, for
        // hooks that reach a remote), plus the todo overlay.
        const proc = spawn(getGitBinaryPath(), rebaseArgs, {
          cwd: this.repoPath,
          env: this.spawnEnv({
            GHG_TODO_FILE: todoFile,
            GIT_SEQUENCE_EDITOR: `cp -- "$GHG_TODO_FILE"`,
          }),
        });

        // A hook or `exec` line that waits for input would otherwise keep this
        // promise (and the UI's busy state) pending forever. Long rebases are
        // legitimate, so allow at least the network-operation budget.
        let settled = false;
        const timeoutMs = Math.max(this.defaultTimeoutMs, GitService.NETWORK_TIMEOUT_MS);
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          try { proc.kill('SIGTERM'); } catch { /* already dead */ }
          reject(new GitError(`Command timed out after ${timeoutMs}ms`, null, rebaseArgs));
        }, timeoutMs);

        let stderr = '';
        proc.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });
        proc.on('close', async (code) => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          if (code === 0) { resolve(); return; }
          // git rebase -i exits non-zero when it intentionally pauses for an `edit`
          // step or a conflict. In both cases `.git/rebase-merge` (or rebase-apply)
          // remains on disk and the UI banner will guide the user to continue / abort.
          // Treat that as a successful "paused" outcome instead of throwing, which
          // would surface a redundant error dialog on top of the banner.
          const gitDir = this.gitDir();
          const paused =
            existsSync(join(gitDir, 'rebase-merge')) ||
            existsSync(join(gitDir, 'rebase-apply'));
          if (paused) { resolve(); return; }
          reject(new GitError(stderr, code, rebaseArgs));
        });
        proc.on('error', (err) => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          reject(new GitError(err.message, null, rebaseArgs));
        });
      });
    } finally {
      await unlink(todoFile).catch(() => {});
    }
  }

  /**
   * Get commits between base and HEAD for interactive rebase preview. A null
   * `base` lists every commit reachable from HEAD, root included (`--root`).
   */
  async getRebaseCommits(base: string | null): Promise<Commit[]> {
    if (base !== null) this.assertSafeRef(base, 'log');
    const args = [
      'log',
      '--format=%x01%x02%x03%H%x00%h%x00%aN%x00%aE%x00%aI%x00%cN%x00%cE%x00%cI%x00%s%x00%P%x00%D%x00%b',
      '--decorate=full',
      '--topo-order',
      '--reverse',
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
      console.warn('Git Graph+: failed to get conflict files:', err instanceof Error ? err.message : err);
      return [];
    }
  }

  async getOperationState(): Promise<{ type: 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'squash' | null }> {
    const [merge, cherryPick, revert] = await Promise.allSettled([
      this.exec(['rev-parse', '--verify', 'MERGE_HEAD'], { silent: true }),
      this.exec(['rev-parse', '--verify', 'CHERRY_PICK_HEAD'], { silent: true }),
      this.exec(['rev-parse', '--verify', 'REVERT_HEAD'], { silent: true }),
    ]);
    if (merge.status === 'fulfilled') return { type: 'merge' };
    // Don't rely on REBASE_HEAD: git leaves it behind after `rebase --continue`
    // succeeds, which would falsely report a rebase as still in progress. The
    // canonical marker is the rebase state directory.
    const gitDir = this.gitDir();
    if (existsSync(join(gitDir, 'rebase-merge')) || existsSync(join(gitDir, 'rebase-apply'))) {
      return { type: 'rebase' };
    }
    if (cherryPick.status === 'fulfilled') return { type: 'cherry-pick' };
    if (revert.status === 'fulfilled') return { type: 'revert' };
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
      case 'cherry-pick': await this.exec(['cherry-pick', '--abort']); break;
      case 'revert': await this.exec(['revert', '--abort']); break;
    }
  }

  // --- Phase 5: Stash, Cherry-pick, Revert, Tags ---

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

  async stashApply(index: number): Promise<void> {
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid stash index');
    await this.exec(['stash', 'apply', `stash@{${index}}`]);
  }

  async stashPop(index: number): Promise<void> {
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid stash index');
    await this.exec(['stash', 'pop', `stash@{${index}}`]);
  }

  async stashDrop(index: number): Promise<void> {
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid stash index');
    await this.exec(['stash', 'drop', `stash@{${index}}`]);
  }

  async stashRename(index: number, newMessage: string): Promise<void> {
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid stash index');
    const ref = `stash@{${index}}`;
    const sha = (await this.exec(['rev-parse', ref])).trim();
    // Renaming a stash means re-storing the same commit under a new reflog
    // subject; `stash store` only prepends a fresh entry when the stored sha
    // differs from the current tip, so it must come *after* the drop (storing
    // the tip's own sha is a no-op and would leave the name unchanged).
    // Capture the original subject first so that if `store` fails after the
    // drop, we can put the stash back instead of stranding it as a dangling
    // commit (the data-loss window of an unguarded drop-then-store).
    const original = (await this.exec(['log', '-1', '--format=%s', sha])).trim();
    await this.exec(['stash', 'drop', ref]);
    try {
      await this.exec(['stash', 'store', '-m', newMessage, sha]);
    } catch (err) {
      await this.exec(['stash', 'store', '-m', original, sha]).catch(() => { /* best effort */ });
      throw err;
    }
  }

  async stashRestoreFiles(index: number, paths: string[]): Promise<void> {
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid stash index');
    if (!paths || paths.length === 0) throw new Error('No paths to restore');
    for (const p of paths) {
      this.assertSafePath(p, 'stash restore');
    }
    await this.exec(['restore', `--source=stash@{${index}}`, '--', ...paths]);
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
    const parents = await Promise.all(list.map(h => this.commitParents(h)));
    if (parents.some(p => p.length > 1)) {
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
    const subject = (await this.exec(['log', '-1', '--format=%s', hash])).trim();
    // `amend! ` with nothing after it is not a marker git (or our rebase
    // editor) recognises, so the commit would never fold into its target.
    if (!subject) throw new Error('Target commit has no subject to amend');
    const staged = (await this.exec(['diff', '--cached', '--name-only'])).trim() !== '';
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

  // --- Phase 6: Search, Commit Template ---

  async searchCommits(query: string, options?: { author?: string; after?: string; before?: string; limit?: number }): Promise<Commit[]> {
    // Defense-in-depth: reject control characters that could inject extra git
    // arguments. spawn() with explicit argv already prevents shell injection,
    // but a newline inside --grep=... lets a single user value carry multiple
    // tokens once git's own argv parser splits on whitespace in some configs.
    const reject = (v: string) => { throw new GitError(`Invalid search input: ${v}`, null, ['log']); };
    // Reject ASCII control chars (newline, CR, NUL, etc.). Spaces and printable
    // punctuation are legitimate in user queries.
    // eslint-disable-next-line no-control-regex
    const hasControl = (v: string) => /[\x00-\x1f\x7f]/.test(v);
    if (query && hasControl(query)) reject(query);
    if (options?.author && hasControl(options.author)) reject(options.author);
    if (options?.after && hasControl(options.after)) reject(options.after);
    if (options?.before && hasControl(options.before)) reject(options.before);

    const args = [
      'log',
      '--format=%x01%x02%x03%H%x00%h%x00%aN%x00%aE%x00%aI%x00%cN%x00%cE%x00%cI%x00%s%x00%P%x00%D%x00%b',
      '--decorate=full',
      '--all',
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
      '--format=%x01%x02%x03%H%x00%h%x00%aN%x00%aE%x00%aI%x00%cN%x00%cE%x00%cI%x00%s%x00%P%x00%D%x00%b',
      '--decorate=full',
      '--all',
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
        '--format=%x01%x02%x03%H%x00%h%x00%aN%x00%aE%x00%aI%x00%cN%x00%cE%x00%cI%x00%s%x00%P%x00%D%x00%b',
        '--decorate=full',
        '-1',
        hash,
      ];
      const [raw, remoteNames] = await Promise.all([this.exec(args), this.getRemoteNames()]);
      const commits = parseLog(raw, remoteNames);
      return commits[0] ?? null;
    } catch (err) {
      console.warn('Git Graph+: failed to get commit by hash:', err instanceof Error ? err.message : err);
      return null;
    }
  }

  // --- Bisect ---

  async bisectStart(bad?: string, good?: string): Promise<string> {
    const args = ['bisect', 'start'];
    if (bad) { this.assertSafeRef(bad, 'bisect start'); args.push(bad); }
    if (good) { this.assertSafeRef(good, 'bisect start'); args.push(good); }
    return this.exec(args);
  }

  async bisectGood(ref?: string): Promise<string> {
    const args = ['bisect', 'good'];
    if (ref) { this.assertSafeRef(ref, 'bisect good'); args.push(ref); }
    return this.exec(args);
  }

  async bisectBad(ref?: string): Promise<string> {
    const args = ['bisect', 'bad'];
    if (ref) { this.assertSafeRef(ref, 'bisect bad'); args.push(ref); }
    return this.exec(args);
  }

  async bisectSkip(): Promise<string> {
    return this.exec(['bisect', 'skip']);
  }

  async bisectReset(): Promise<string> {
    return this.exec(['bisect', 'reset']);
  }

  async bisectLog(): Promise<string> {
    return this.exec(['bisect', 'log']);
  }

  /**
   * The bisect banner's message, read from the repository itself so a bisect
   * started, advanced or reset in a terminal shows the same way as one driven
   * from the UI. Mirrors what `git bisect good/bad` print (the banner parses
   * that text): `Bisecting: N revisions left to test after this (roughly K
   * steps)` + `[<sha>] <subject>`, or `<sha> is the first bad commit`.
   * `null` when no bisect is in progress.
   */
  async bisectStatus(): Promise<string | null> {
    // Per-worktree state: BISECT_START lives in the worktree's own gitdir.
    if (!existsSync(join(this.gitDir(), 'BISECT_START'))) return null;

    const log = await this.exec(['bisect', 'log']).catch(() => '');
    const found = parseBisectCulprit(log);
    if (found) return `${found.sha} is the first bad commit\ncommit ${found.sha}\n\n    ${found.subject}`;

    const refs = (await this.exec(['for-each-ref', '--format=%(refname)', 'refs/bisect/'])).split('\n').filter(Boolean);
    const goods = refs.filter((r) => r.startsWith('refs/bisect/good-'));
    if (!refs.includes('refs/bisect/bad') || goods.length === 0) {
      return 'Bisecting: waiting for both good and bad commits';
    }
    const vars = await this.exec(['rev-list', '--bisect-vars', 'refs/bisect/bad', '--not', ...goods]);
    const nr = Number(vars.match(/^bisect_nr=(\d+)/m)?.[1] ?? 0);
    const steps = Number(vars.match(/^bisect_steps=(\d+)/m)?.[1] ?? 0);
    const current = (await this.exec(['log', '-1', '--format=%H %s', 'HEAD'])).trim();
    const space = current.indexOf(' ');
    const sha = space < 0 ? current : current.slice(0, space);
    const subject = space < 0 ? '' : current.slice(space + 1);
    return `Bisecting: ${nr} ${nr === 1 ? 'revision' : 'revisions'} left to test after this (roughly ${steps} ${steps === 1 ? 'step' : 'steps'})\n[${sha}] ${subject}`;
  }

  // --- Submodules ---

  async submoduleStatus(): Promise<Array<{ hash: string; path: string; status: string }>> {
    const raw = await this.exec(['submodule', 'status']);
    if (!raw.trim()) { return []; }
    return raw.trim().split('\n').filter(Boolean).map(line => {
      const match = line.match(/^([+ -U])([0-9a-f]+)\s+(\S+)/);
      if (!match) { return { hash: '', path: line.trim(), status: '?' }; }
      return { hash: match[2], path: match[3], status: match[1] === ' ' ? 'clean' : match[1] === '+' ? 'modified' : match[1] === '-' ? 'uninitialized' : 'conflict' };
    });
  }

  async submoduleUpdate(init?: boolean): Promise<string> {
    const args = ['submodule', 'update'];
    if (init) { args.push('--init', '--recursive'); }
    return this.exec(args);
  }

  // --- Git LFS ---

  /** True for LFS errors that are expected configuration limits (file:// or ssh:
   *  remote with no lock server, no remote configured, etc.) rather than real
   *  failures the user should be alerted about. */
  private isExpectedLfsFailure(stderr: string): boolean {
    const s = stderr.toLowerCase();
    return (
      s.includes('missing protocol') ||                  // file:// / unsupported remote
      s.includes('standalone transfer agent') ||          // file:// fallback hint
      s.includes('no such remote') ||
      s.includes("'origin' does not appear to be a git repository") ||
      s.includes('lfs.url') ||                            // unconfigured lock server
      s.includes('this operation requires existing locks') ||
      s.includes('is not a git command') ||              // git-lfs not installed
      s.includes('not a git repository')
    );
  }

  async lfsLsFiles(): Promise<Array<{ oid: string; path: string }>> {
    try {
      const raw = await this.exec(['lfs', 'ls-files']);
      return parseLfsFiles(raw);
    } catch (err) {
      // Stay silent when git-lfs is just not installed (exitCode null = spawn
      // ENOENT) or when the failure is a known configuration limit. Only
      // surface unexpected failures so the warning channel stays signal.
      if (err instanceof GitError && err.exitCode !== null && !this.isExpectedLfsFailure(err.stderr)) {
        this.warn(`LFS ls-files failed: ${err.stderr || err.message}`);
      }
      console.warn('Git Graph+: LFS ls-files failed:', err instanceof Error ? err.message : err);
      return [];
    }
  }

  async lfsLock(file: string): Promise<string> {
    this.assertSafePath(file, 'lfs lock');
    const out = await this.exec(['lfs', 'lock', '--', file]);
    this.resetLfsLocksBackoff(); // the server evidently supports locking now
    return out;
  }

  async lfsUnlock(file: string, force?: boolean): Promise<string> {
    this.assertSafePath(file, 'lfs unlock');
    const args = ['lfs', 'unlock'];
    if (force) { args.push('--force'); }
    args.push('--', file);
    const out = await this.exec(args);
    this.resetLfsLocksBackoff();
    return out;
  }

  /**
   * Forget a previous `lfs locks` failure so the next {@link lfsLocks} call asks
   * the server again. Called on a manual refresh and after a successful
   * lock/unlock, so a server that gains lock support is picked up right away.
   */
  resetLfsLocksBackoff(): void {
    this.lfsLocksRetryAt = 0;
  }

  /**
   * Lists LFS locks from the remote's lock server. This is background, best-
   * effort data (lock badges in the file list), so a failure never surfaces as
   * a warning: many hosts serve LFS objects but not the optional locking API
   * (e.g. Bitbucket Server answers 501 Not Implemented, issue #70). After a
   * failure the call is skipped for {@link LFS_LOCKS_RETRY_MS} instead of
   * hitting the server on every commit selection.
   */
  async lfsLocks(): Promise<Array<{ path: string; owner: string; id: string }>> {
    if (Date.now() < this.lfsLocksRetryAt) { return []; }
    try {
      const raw = await this.exec(['lfs', 'locks']);
      return parseLfsLocks(raw);
    } catch (err) {
      this.lfsLocksRetryAt = Date.now() + LFS_LOCKS_RETRY_MS;
      console.warn('Git Graph+: LFS locks unavailable, retrying later:', err instanceof Error ? err.message : err);
      return [];
    }
  }

  // --- File tree at commit ---

  async lsTree(ref: string, path?: string): Promise<Array<{ mode: string; type: 'blob' | 'tree'; hash: string; name: string }>> {
    this.assertSafeRef(ref, 'ls-tree');
    const args = ['ls-tree', ref];
    if (path) {
      this.assertSafePath(path, 'ls-tree');
      args.push('--', path);
    }
    const raw = await this.exec(args);
    if (!raw.trim()) { return []; }
    return raw.trim().split('\n').filter(Boolean).map(line => {
      const match = line.match(/^(\d+)\s+(blob|tree)\s+([0-9a-f]+)\s+(.+)$/);
      if (!match) { return { mode: '', type: 'blob' as const, hash: '', name: line }; }
      return { mode: match[1], type: match[2] as 'blob' | 'tree', hash: match[3], name: match[4] };
    });
  }

  // --- Statistics ---

  async statsCommitsByAuthor(): Promise<Array<{ author: string; email: string; count: number }>> {
    const raw = await this.exec(['shortlog', '-sne', '--all', '--no-merges']);
    if (!raw.trim()) { return []; }
    return raw.trim().split('\n').filter(Boolean).map(line => {
      const match = line.match(/^\s*(\d+)\s+(.+?)\s+<(.+?)>$/);
      if (!match) { return { author: line.trim(), email: '', count: 0 }; }
      return { author: match[2].trim(), email: match[3].trim(), count: parseInt(match[1], 10) };
    });
  }

  async statsCommitsByWeekdayHour(): Promise<Array<{ weekday: number; hour: number; count: number }>> {
    const raw = await this.exec(['log', '--all', '--format=%aI', '--no-merges']);
    if (!raw.trim()) { return []; }
    const grid = new Map<string, number>();
    for (const line of raw.trim().split('\n').filter(Boolean)) {
      const bin = binCommitTime(line.trim());
      if (!bin) continue;
      const key = `${bin.weekday}-${bin.hour}`;
      grid.set(key, (grid.get(key) ?? 0) + 1);
    }
    return Array.from(grid.entries()).map(([key, count]) => {
      const [weekday, hour] = key.split('-').map(Number);
      return { weekday, hour, count };
    });
  }

  // --- Patch ---

  /**
   * `git format-patch` for one commit, as a latin1 string (one char per byte)
   * so the caller can write it back with `Buffer.from(patch, 'latin1')` and
   * keep file content in any encoding byte-exact (#101).
   */
  async formatPatch(hash: string, paths?: string[]): Promise<string> {
    this.assertSafeRef(hash, 'format-patch');
    const args = ['format-patch', '-1', hash, '--stdout'];
    if (paths && paths.length > 0) {
      for (const p of paths) {
        this.assertSafePath(p, 'format-patch');
      }
      args.push('--', ...paths);
    }
    return this.exec(args, { decode: 'binary' });
  }

  /** Diff from `hash` to the working tree; `paths` narrows it like {@link diffCommits}. */
  async diffCommitToWorking(hash: string, paths?: string[]): Promise<DiffData[]> {
    this.assertSafeRef(hash, 'diff');
    const args = ['diff', '--no-color', hash];
    if (paths?.length) {
      for (const p of paths) this.assertSafePath(p, 'diff');
      args.push('--', ...paths);
    }
    const raw = await this.exec(args, { decode: 'content' });
    return this.attachDiffContent(parseDiff(raw), { kind: 'ref', ref: hash }, { kind: 'working' });
  }

  // --- Git Flow ---

  private async localBranchExists(name: string): Promise<boolean> {
    this.assertSafeRef(name, 'branch exists');
    try {
      await this.exec(['show-ref', '--verify', '--quiet', `refs/heads/${name}`], { silent: true });
      return true;
    } catch {
      return false;
    }
  }

  private async assertLocalBranchExists(name: string, operation: string): Promise<void> {
    if (await this.localBranchExists(name)) return;
    throw new GitError(`${operation} reported success, but branch '${name}' was not created.`, 1, []);
  }

  private async pullRebaseBranchesBehindUpstream(branchNames: string[]): Promise<void> {
    const names = Array.from(new Set(branchNames.filter(Boolean)));
    if (names.length === 0) return;
    const nameSet = new Set(names);
    const branches = await this.branches();
    const behindBranches = branches
      .filter(branch => !branch.remote && nameSet.has(branch.name) && !!branch.upstream && !branch.upstreamGone && branch.behind > 0);
    if (behindBranches.length === 0) return;

    const currentBranch = branches.find(branch => branch.current && !branch.remote)?.name;
    const originalRef = currentBranch
      ?? await this.exec(['rev-parse', '--verify', 'HEAD'], { silent: true }).then(s => s.trim()).catch(() => undefined);
    let checkedOutBranch = currentBranch;

    for (const branch of behindBranches) {
      if (checkedOutBranch !== branch.name) {
        await this.checkout(branch.name);
        checkedOutBranch = branch.name;
      }
      await this.pull(undefined, undefined, { rebase: true });
    }

    if (originalRef && checkedOutBranch !== originalRef) {
      await this.checkout(originalRef);
    }
  }

  private async requireFlowConfig(): Promise<GitFlowConfig> {
    const config = await this.getFlowConfig();
    if (!config) {
      throw new GitError('Git Flow is not initialized for this repository.', 1, ['flow']);
    }
    return config;
  }

  private flowConfigMatches(config: GitFlowConfig, options: GitFlowConfig): boolean {
    return config.productionBranch === options.productionBranch
      && config.developBranch === options.developBranch
      && config.featurePrefix === options.featurePrefix
      && config.releasePrefix === options.releasePrefix
      && config.hotfixPrefix === options.hotfixPrefix
      && config.versionTagPrefix === options.versionTagPrefix;
  }

  private async clearFlowBranchConfig(): Promise<void> {
    await Promise.all([
      this.exec(['config', '--local', '--unset-all', 'gitflow.branch.master'], { silent: true }).catch(() => undefined),
      this.exec(['config', '--local', '--unset-all', 'gitflow.branch.develop'], { silent: true }).catch(() => undefined),
    ]);
  }

  private async writeFlowConfig(options: GitFlowConfig): Promise<void> {
    await this.exec(['config', '--local', '--replace-all', 'gitflow.branch.master', options.productionBranch]);
    await this.exec(['config', '--local', '--replace-all', 'gitflow.branch.develop', options.developBranch]);
    await this.exec(['config', '--local', '--replace-all', 'gitflow.prefix.feature', options.featurePrefix]);
    await this.exec(['config', '--local', '--replace-all', 'gitflow.prefix.release', options.releasePrefix]);
    await this.exec(['config', '--local', '--replace-all', 'gitflow.prefix.hotfix', options.hotfixPrefix]);
    await this.exec(['config', '--local', '--replace-all', 'gitflow.prefix.versiontag', options.versionTagPrefix]);
  }

  async flowInit(options: {
    productionBranch: string;
    developBranch: string;
    featurePrefix: string;
    releasePrefix: string;
    hotfixPrefix: string;
    versionTagPrefix: string;
  }): Promise<string> {
    if (options.productionBranch === options.developBranch) {
      throw new GitError('Git Flow production and develop branches must be different.', 1, ['flow', 'init']);
    }

    if (!(await this.localBranchExists(options.productionBranch))) {
      throw new GitError(
        `Branch '${options.productionBranch}' does not exist. Create the production branch first or ensure at least one commit exists.`,
        1,
        ['flow', 'init']
      );
    }
    await this.pullRebaseBranchesBehindUpstream([options.productionBranch]);

    await this.clearFlowBranchConfig();
    await this.exec(['config', '--local', '--replace-all', 'gitflow.branch.master', options.productionBranch]);
    await this.exec(['config', '--local', '--replace-all', 'gitflow.branch.develop', options.developBranch]);
    await this.exec(['flow', 'init', '-f', '-d']);

    if (!(await this.localBranchExists(options.developBranch))) {
      await this.exec(['branch', options.developBranch, options.productionBranch]);
    }
    await this.assertLocalBranchExists(options.developBranch, 'Git Flow initialization');

    await this.writeFlowConfig(options);

    const persistedConfig = await this.getFlowConfig();
    if (!persistedConfig || !this.flowConfigMatches(persistedConfig, options)) {
      throw new GitError('Git Flow initialization did not persist the requested configuration.', 1, ['flow', 'init']);
    }

    return 'Git Flow initialized';
  }

  async flowFeatureStart(name: string): Promise<string> {
    this.assertSafeRef(name, 'flow feature start');
    const config = await this.requireFlowConfig();
    await this.pullRebaseBranchesBehindUpstream([config.developBranch]);
    const result = await this.exec(['flow', 'feature', 'start', name]);
    await this.assertLocalBranchExists(`${config.featurePrefix}${name}`, 'Git Flow feature start');
    return result;
  }

  async flowFeatureFinish(name: string): Promise<string> {
    this.assertSafeRef(name, 'flow feature finish');
    const config = await this.requireFlowConfig();
    await this.pullRebaseBranchesBehindUpstream([
      config.developBranch,
      `${config.featurePrefix}${name}`,
    ]);
    return this.exec(['flow', 'feature', 'finish', name]);
  }

  async flowReleaseStart(version: string): Promise<string> {
    this.assertSafeRef(version, 'flow release start');
    const config = await this.requireFlowConfig();
    await this.pullRebaseBranchesBehindUpstream([config.developBranch]);
    const result = await this.exec(['flow', 'release', 'start', version]);
    await this.assertLocalBranchExists(`${config.releasePrefix}${version}`, 'Git Flow release start');
    return result;
  }

  async flowReleaseFinish(version: string): Promise<string> {
    this.assertSafeRef(version, 'flow release finish');
    const config = await this.requireFlowConfig();
    await this.pullRebaseBranchesBehindUpstream([
      config.productionBranch,
      config.developBranch,
      `${config.releasePrefix}${version}`,
    ]);
    return this.exec(['flow', 'release', 'finish', '-m', version, version]);
  }

  async flowHotfixStart(version: string): Promise<string> {
    this.assertSafeRef(version, 'flow hotfix start');
    const config = await this.requireFlowConfig();
    await this.pullRebaseBranchesBehindUpstream([config.productionBranch]);
    const result = await this.exec(['flow', 'hotfix', 'start', version]);
    await this.assertLocalBranchExists(`${config.hotfixPrefix}${version}`, 'Git Flow hotfix start');
    return result;
  }

  async flowHotfixFinish(version: string): Promise<string> {
    this.assertSafeRef(version, 'flow hotfix finish');
    const config = await this.requireFlowConfig();
    await this.pullRebaseBranchesBehindUpstream([
      config.productionBranch,
      config.developBranch,
      `${config.hotfixPrefix}${version}`,
    ]);
    return this.exec(['flow', 'hotfix', 'finish', '-m', version, version]);
  }

  async getFlowConfig(): Promise<GitFlowConfig | null> {
    try {
      const [production, develop, feature, release, hotfix, versionTag] = await Promise.all([
        this.exec(['config', '--local', '--get', 'gitflow.branch.master']).then(s => s.trim()),
        this.exec(['config', '--local', '--get', 'gitflow.branch.develop']).then(s => s.trim()),
        this.exec(['config', '--local', '--get', 'gitflow.prefix.feature']).then(s => s.trim()),
        this.exec(['config', '--local', '--get', 'gitflow.prefix.release']).then(s => s.trim()),
        this.exec(['config', '--local', '--get', 'gitflow.prefix.hotfix']).then(s => s.trim()),
        this.exec(['config', '--local', '--get', 'gitflow.prefix.versiontag']).then(s => s.trim()).catch(() => ''),
      ]);
      return {
        productionBranch: production,
        developBranch: develop,
        featurePrefix: feature,
        releasePrefix: release,
        hotfixPrefix: hotfix,
        versionTagPrefix: versionTag,
      };
    } catch (err) {
      if (err instanceof GitError && err.exitCode === 1) return null;
      console.warn('Git Graph+: failed to get flow config:', err instanceof Error ? err.message : err);
      return null;
    }
  }

  async getFlowBranches(): Promise<{ features: string[]; releases: string[]; hotfixes: string[] }> {
    const config = await this.getFlowConfig();
    if (!config) return { features: [], releases: [], hotfixes: [] };

    const raw = await this.exec(['branch', '--list']).then(s => s.trim());
    const branches = raw.split('\n').map(b => b.replace(/^\*?\s+/, '').trim()).filter(Boolean);

    return {
      features: branches.filter(b => b.startsWith(config.featurePrefix)),
      releases: branches.filter(b => b.startsWith(config.releasePrefix)),
      hotfixes: branches.filter(b => b.startsWith(config.hotfixPrefix)),
    };
  }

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
    args.push(worktreePath);
    if (branch) {
      args.push(branch);
    }
    await this.exec(args);
  }

  async worktreeRemove(worktreePath: string, force?: boolean): Promise<void> {
    const args = ['worktree', 'remove'];
    if (force) { args.push('--force'); }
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
    const remotes = await this.getRemoteNames();
    for (const r of remotes) {
      await this.execWithAuthRetry(['push', r, `refs/tags/${name}`], r);
    }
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
    const remotes = await this.getRemoteNames();
    const errors: unknown[] = [];
    for (const r of remotes) {
      try {
        await this.execWithAuthRetry(['push', r, `:refs/tags/${name}`], r);
      } catch (err) {
        // A tag that was never pushed to this remote makes git fail with
        // "remote ref does not exist" — that's already the desired end state,
        // so skip it and keep deleting from the remaining remotes. Anything
        // else (auth, network) is collected and surfaced after every remote
        // has been attempted, so one bad remote can't block the others.
        if (err instanceof GitError && /remote ref does not exist/i.test(err.stderr)) {
          continue;
        }
        errors.push(err);
      }
    }
    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      // Surface every failing remote, not just the first, so one error doesn't
      // hide the others.
      throw new AggregateError(errors, `Failed to delete tag from ${errors.length} remotes`);
    }
  }

  // --- Image at ref (binary-safe) ---

  async getImageBase64(ref: string, filePath: string): Promise<string> {
    this.assertSafeRef(ref, 'show');
    if (typeof filePath !== 'string' || filePath.length === 0) {
      throw new GitError('Invalid filePath for show', null, []);
    }
    // Reject absolute paths and any segment equal to '..' to keep reads within the repo tree.
    if (filePath.startsWith('/') || filePath.split(/[\\/]/).includes('..')) {
      throw new GitError(`Unsafe filePath: ${filePath}`, null, []);
    }
    const MAX_IMAGE_SIZE = 50 * 1024 * 1024; // 50MB limit
    return new Promise((resolve, reject) => {
      const proc = spawn(getGitBinaryPath(), ['show', `${ref}:${filePath}`], {
        cwd: this.repoPath,
        env: this.spawnEnv(),
      });

      const timer = setTimeout(() => { proc.kill('SIGTERM'); reject(new GitError('Image load timed out', null, ['show'])); }, 30000);
      const chunks: Buffer[] = [];
      let totalSize = 0;
      proc.stdout.on('data', (data: Buffer) => {
        totalSize += data.length;
        if (totalSize > MAX_IMAGE_SIZE) { proc.kill('SIGTERM'); return; }
        chunks.push(data);
      });

      let stderr = '';
      proc.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });

      proc.on('close', (code) => {
        clearTimeout(timer);
        if (totalSize > MAX_IMAGE_SIZE) {
          reject(new GitError('Image file too large', null, ['show', `${ref}:${filePath}`]));
        } else if (code === 0) {
          const buffer = Buffer.concat(chunks);
          resolve(buffer.toString('base64'));
        } else {
          reject(new GitError(stderr, code, ['show', `${ref}:${filePath}`]));
        }
      });
      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(new GitError(err.message, null, ['show', `${ref}:${filePath}`]));
      });
    });
  }

  async isFlowInstalled(): Promise<boolean> {
    try {
      await this.exec(['flow', 'version']);
      return true;
    } catch (err) { console.warn('Git Graph+: flow version check failed:', err instanceof Error ? err.message : err); return false; }
  }

  async isFlowInitialized(): Promise<boolean> {
    try {
      const config = await this.getFlowConfig();
      if (!config) return false;
      const [productionExists, developExists] = await Promise.all([
        this.localBranchExists(config.productionBranch),
        this.localBranchExists(config.developBranch),
      ]);
      return productionExists && developExists;
    } catch (err) {
      if (err instanceof GitError && err.exitCode === 1) return false;
      console.warn('Git Graph+: flow init check failed:', err instanceof Error ? err.message : err);
      return false;
    }
  }

}

/**
 * Build a `git commit --amend` command for use in interactive rebase exec lines.
 * Single-line messages → `--no-edit -m 'msg'`.
 * Multi-line messages → POSIX printf pipeline to preserve newlines.
 */
export function buildAmendCommandStr(message: string, escape: (s: string) => string): string {
  if (!message.includes('\n')) {
    return `git commit --amend --no-edit -m ${escape(message)}`;
  }
  const parts = message.split('\n').map(l => escape(l));
  return `printf '%s\\n' ${parts.join(' ')} | git commit --amend -F -`;
}
