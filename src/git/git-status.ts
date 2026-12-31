import { GitError } from './git-error';
import type { GitHost } from './git-host';
import { parseStatusPorcelainZ, splitStatus, uncommittedFiles } from './git-parser';
import type { ChangedFile, UncommittedChanges } from './types';

/**
 * Everything that isn't committed, each untracked file on its own. The graph's
 * row and the lists of files ask for it at the same time.
 */
export function readStatus(git: Pick<GitHost, 'exec' | 'dedupe'>): Promise<ReturnType<typeof parseStatusPorcelainZ>> {
  return git.dedupe('status', async () => parseStatusPorcelainZ(await git.exec(['status', '--porcelain', '-z', '-uall'])));
}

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
    return splitStatus(await readStatus(this.git));
  }

  /** uncommitted(), as one list with the counts. */
  async uncommittedChanges(): Promise<UncommittedChanges> {
    const files = uncommittedFiles(await readStatus(this.git));
    const staged = files.filter(f => f.staged).length;
    return { staged, unstaged: files.length - staged, files };
  }
}
