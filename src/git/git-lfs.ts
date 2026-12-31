import { GitError } from './git-error';
import { parseLfsFiles, parseLfsLocks } from './git-parser';
import type { LfsFile, LfsLock } from './types';
import { logWarning } from '../utils/log';

/** How long {@link GitLfs.locks} stays quiet after the lock server failed
 *  (e.g. a host without the LFS locking API) before asking again. */
export const LFS_LOCKS_RETRY_MS = 30 * 60 * 1000;

/** The git access GitLfs needs, provided by GitService. */
export interface LfsGitHost {
  exec(args: string[]): Promise<string>;
  assertSafePath(file: string, context: string): void;
  /** A non-fatal failure the user should hear about (GitService.warn). */
  warn(message: string): void;
}

/** Git LFS through the `git lfs` CLI: tracked files and the lock server. */
export class GitLfs {
  /** Epoch ms before which `locks` skips the server; 0 = ask now. */
  private locksRetryAt = 0;

  constructor(private readonly git: LfsGitHost) {}

  /** True for LFS errors that are expected configuration limits (file:// or ssh:
   *  remote with no lock server, no remote configured, etc.) rather than real
   *  failures the user should be alerted about. */
  private isExpectedFailure(stderr: string): boolean {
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

  /** Whether a file has LFS's filter, by any of git's attribute files. Without
   *  one `git lfs` isn't run: it writes `lfs.repositoryformatversion` to the
   *  config of whatever repository it is asked about. */
  private async isUsed(): Promise<boolean> {
    try {
      return await this.git.exec(['ls-files', '-z', '--', ':(attr:filter=lfs)']) !== '';
    } catch {
      // Git before 2.13 can't look for attributes: LFS itself has to tell.
      return true;
    }
  }

  async lsFiles(): Promise<LfsFile[]> {
    if (!await this.isUsed()) return [];
    try {
      const raw = await this.git.exec(['lfs', 'ls-files']);
      return parseLfsFiles(raw);
    } catch (err) {
      // Stay silent when git-lfs is just not installed, git didn't start at
      // all (exitCode null), or the failure is a known configuration limit. Only
      // surface unexpected failures so the warning channel stays signal.
      if (err instanceof GitError && err.exitCode !== null && !this.isExpectedFailure(err.stderr)) {
        this.git.warn(`LFS ls-files failed: ${err.stderr || err.message}`);
      } else {
        logWarning('LFS ls-files failed', err);
      }
      return [];
    }
  }

  async lock(file: string): Promise<string> {
    this.git.assertSafePath(file, 'lfs lock');
    const out = await this.git.exec(['lfs', 'lock', '--', file]);
    this.resetLocksBackoff(); // the server evidently supports locking now
    return out;
  }

  async unlock(file: string, force?: boolean): Promise<string> {
    this.git.assertSafePath(file, 'lfs unlock');
    const args = ['lfs', 'unlock'];
    if (force) { args.push('--force'); }
    args.push('--', file);
    const out = await this.git.exec(args);
    this.resetLocksBackoff();
    return out;
  }

  /**
   * Forget a previous `lfs locks` failure so the next {@link locks} call asks
   * the server again. Called on a manual refresh and after a successful
   * lock/unlock, so a server that gains lock support is picked up right away.
   */
  resetLocksBackoff(): void {
    this.locksRetryAt = 0;
  }

  /**
   * Lists LFS locks from the remote's lock server. This is background, best-
   * effort data (lock badges in the file list), so a failure never surfaces as
   * a warning: many hosts serve LFS objects but not the optional locking API
   * (e.g. Bitbucket Server answers 501 Not Implemented, issue #70). After a
   * failure the call is skipped for {@link LFS_LOCKS_RETRY_MS} instead of
   * hitting the server on every commit selection.
   */
  async locks(): Promise<LfsLock[]> {
    if (Date.now() < this.locksRetryAt) { return []; }
    try {
      const raw = await this.git.exec(['lfs', 'locks', '--json']);
      return parseLfsLocks(raw);
    } catch (err) {
      this.locksRetryAt = Date.now() + LFS_LOCKS_RETRY_MS;
      logWarning('LFS locks unavailable, retrying later', err);
      return [];
    }
  }
}
