import type { PlatformPath } from 'path';
import type { GitVersion } from './git-binary';
import type { ExecOptions } from './git-host';

/** One git run: ExecOptions plus what the caller supplies. */
export interface RepoGitRun extends Omit<ExecOptions, 'timeout'> {
  cwd: string;
  /** The session's environment (askpass). The variables every git process is
   *  pinned to win over it; `env`, for this command alone, wins over those. */
  extraEnv?: Record<string, string>;
  timeoutMs: number;
  /** Decoder label for `decode: 'content'` text that isn't UTF-8; null = UTF-8 only. */
  fallbackEncoding: string | null;
}

export interface FileInfo {
  size: number;
  mtimeMs: number;
  isSymbolicLink: boolean;
}

/**
 * The machine a repository is on: running git there and reading the files git
 * leaves in the gitdir or the working tree. The git modules reach both only
 * through this, so a repository need not be on this machine.
 */
export interface RepoHost {
  /** 'local', 'ssh:<id>', 'runtime:<id>' or 'wsl:<distribution>': what tells one path on two machines apart. */
  readonly id: string;
  /** Whether its paths are the same in any case. */
  readonly ignoresCase: boolean;
  /** The user's home folder there. */
  readonly home: string;
  /** Path rules of that machine, which may differ from this one's. */
  readonly path: PlatformPath;
  /** Resolves with stdout, or rejects with a GitError. */
  runGit(args: string[], run: RepoGitRun): Promise<string>;
  /** Null when git can't be run there or its version can't be read. */
  gitVersion(): Promise<GitVersion | null>;
  /** See resolveGitDirs. */
  gitDirs(repoPath: string): Promise<{ gitDir: string; commonDir: string }>;
  exists(path: string): Promise<boolean>;
  /** Follows symlinks; null when it can't be read. */
  stat(path: string): Promise<FileInfo | null>;
  /** The link itself; null when it can't be read. */
  lstat(path: string): Promise<FileInfo | null>;
  /** The path with the links in its folders followed. Rejects when it isn't there. */
  realPath(path: string): Promise<string>;
  readFile(path: string): Promise<Buffer>;
  readLink(path: string): Promise<string>;
  writeFile(path: string, text: string): Promise<void>;
  appendFile(path: string, text: string): Promise<void>;
  removeFile(path: string): Promise<void>;
  /** With the folders above it; it may be there already. */
  makeDir(path: string): Promise<void>;
  /** The folders below `folder` that hold a `.git`, at most `maxDepth` down.
   *  Doesn't look inside those, nor in hidden folders or ones named in `skip`. */
  gitFolders(folder: string, options: { maxDepth: number; skip: ReadonlySet<string> }): Promise<string[]>;
}
