import { GitError } from './git-error';
import type { GitHost } from './git-host';
import { parseStatusPorcelainZ, splitStatus, uncommittedFiles } from './git-parser';
import type { ChangedFile, UncommittedChanges } from './types';

/** The working tree: what changed and what is ignored. */
export class GitStatus {
  constructor(private readonly git: GitHost) {}

  /**
   * Which of `paths` (repo-relative, '/'-separated) .gitignore excludes, from
   * one `git check-ignore`. A tracked file is never reported, whatever the
   * patterns say, since ignore rules don't apply to it.
   */
  async ignoredPaths(paths: string[]): Promise<Set<string>> {
    const names = paths.filter(p => p.length > 0 && !p.includes('\0'));
    if (names.length === 0) return new Set();
    try {
      const out = await this.git.exec(['check-ignore', '-z', '--stdin'], { stdin: names.join('\0') + '\0' });
      return new Set(out.split('\0').filter(Boolean));
    } catch (err) {
      // Exit 1 just means none of them is ignored.
      if (err instanceof GitError && err.exitCode === 1) return new Set();
      throw err;
    }
  }

  async isDirty(): Promise<boolean> {
    const raw = await this.git.exec(['status', '--porcelain', '-uno']);
    return raw.trim().length > 0;
  }

  async uncommitted(): Promise<{ staged: ChangedFile[]; unstaged: ChangedFile[] }> {
    const raw = await this.git.exec(['status', '--porcelain', '-z', '-uall']);
    return splitStatus(parseStatusPorcelainZ(raw));
  }

  /** uncommitted(), as one list with the counts. */
  async uncommittedChanges(): Promise<UncommittedChanges> {
    const files = uncommittedFiles(parseStatusPorcelainZ(await this.git.exec(['status', '--porcelain', '-z', '-uall'])));
    const staged = files.filter(f => f.staged).length;
    return { staged, unstaged: files.length - staged, files };
  }
}
