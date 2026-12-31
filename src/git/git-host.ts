import type { TurnOf } from './command-turns';
import type { RepoHost } from './repo-host';
import type { BranchInfo, StashEntry, WorktreeInfo } from './types';

/** How one git call runs; see GitService.exec. */
export interface ExecOptions {
  stdin?: string | Buffer;
  timeout?: number;
  maxBufferBytes?: number;
  /**
   * How stdout is turned into a string:
   * - `utf8` (default): git's own output (refs, log formats, porcelain).
   * - `content`: carries file bytes (diffs, `show <ref>:<file>`), decoded
   *   with the fallback encoding when it isn't UTF-8.
   * - `binary`: latin1, one char per byte, for patches that are fed back to
   *   git and must round-trip byte-exact whatever the file's encoding.
   * - `base64`: the raw bytes base64-encoded (images for the webview).
   */
  decode?: 'utf8' | 'content' | 'binary' | 'base64';
  /** Extra environment for this command only. */
  env?: Record<string, string>;
}

/**
 * What GitService lends the modules it delegates to (GitPush, GitStash, ...).
 * Each module declares the part it uses as its own host interface, so a test
 * can hand it just that. Calls go back through the GitService instance, so a
 * test that stubs `exec` (or `branches`, ...) on it reaches every module.
 */
export interface GitHost {
  readonly repoPath: string;
  /** The machine the repository is on. */
  readonly repoHost: RepoHost;
  /** The `gitGraphPlus.diffEncoding` fallback for file text that is not UTF-8. */
  fallbackEncoding(): string | null;
  exec(args: string[], options?: ExecOptions): Promise<string>;
  /** A network command: retried once after the user signs in. */
  execWithAuthRetry(args: string[], remote?: string): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  assertSafePath(path: string, context: string): void;
  /** A filesystem path (a worktree location) git could read as an option. */
  assertSafeArgPath(path: string, context: string): void;
  /** A non-fatal failure the user should hear about. */
  warn(what: string, err?: unknown): void;
  /** This worktree's own git dir. */
  gitDir(): Promise<string>;
  /** The timeout for a command that may legitimately run long (network budget). */
  longTimeoutMs(): number;
  /** Shares one in-flight read per repo and key across GitService instances. */
  dedupe<T>(key: string, fn: () => Promise<T>): Promise<T>;
  /** Runs a command after those of its kind that were asked for before it. */
  inTurn<T>(kind: TurnOf, command: () => Promise<T>): Promise<T>;
  getRemoteNames(): Promise<string[]>;
  /** Drop the cached remote names after adding or removing a remote. */
  invalidateRemoteNames(): void;
  branches(): Promise<BranchInfo[]>;
  stashList(): Promise<StashEntry[]>;
  worktreeList(): Promise<WorktreeInfo[]>;
  shortHash(hash: string): Promise<string>;
  /** A commit's parent hashes; empty when it can't be read. */
  commitParents(hash: string): Promise<string[]>;
  getEmptyTreeRef(): Promise<string>;
  fileExistsAtRef(ref: string, file: string): Promise<boolean>;
  /** A commit's first parent, or the empty tree for a root commit. */
  resolveDiffBaseRef(hash: string): Promise<string>;
  /** The environment a git process runs with. */
  processEnv(): NodeJS.ProcessEnv;
}
