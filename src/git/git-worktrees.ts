import { gitVersionAtLeast, type GitVersion } from './git-binary';
import { parseWorktreeList } from './git-parser';
import type { RepoHost } from './repo-host';
import type { WorktreeInfo } from './types';

/** First git with `worktree list -z`, which keeps a path with a newline whole. */
const WORKTREE_LIST_Z_GIT: GitVersion = [2, 36, 0];

/** The git access GitWorktrees needs, provided by GitService. */
export interface WorktreesGitHost {
  readonly repoHost: RepoHost;
  exec(args: string[]): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  /** A filesystem path (a worktree location) git could read as an option. */
  assertSafeArgPath(path: string, context: string): void;
  dedupe<T>(key: string, fn: () => Promise<T>): Promise<T>;
}

/** Linked worktrees: listing, adding, removing and pruning them. */
export class GitWorktrees {
  constructor(private readonly git: WorktreesGitHost) {}

  async worktreeList(): Promise<WorktreeInfo[]> {
    return this.git.dedupe('worktreeList', async () => {
      const version = await this.git.repoHost.gitVersion();
      if (version && gitVersionAtLeast(version, WORKTREE_LIST_Z_GIT)) {
        return parseWorktreeList(await this.git.exec(['worktree', 'list', '--porcelain', '-z']), '\0');
      }
      return parseWorktreeList(await this.git.exec(['worktree', 'list', '--porcelain']));
    });
  }

  async worktreeAdd(worktreePath: string, branch?: string, newBranch?: string): Promise<void> {
    if (newBranch) { this.git.assertSafeRef(newBranch, 'worktree add'); }
    if (branch) { this.git.assertSafeRef(branch, 'worktree add'); }
    const args = ['worktree', 'add'];
    if (newBranch) {
      args.push('-b', newBranch);
    }
    this.git.assertSafeArgPath(worktreePath, 'worktree add');
    args.push(worktreePath);
    if (branch) {
      args.push(branch);
    }
    await this.git.exec(args);
  }

  async worktreeRemove(worktreePath: string, force?: boolean): Promise<void> {
    const args = ['worktree', 'remove'];
    if (force) { args.push('--force'); }
    this.git.assertSafeArgPath(worktreePath, 'worktree remove');
    args.push(worktreePath);
    await this.git.exec(args);
  }

  async worktreePrune(): Promise<void> {
    await this.git.exec(['worktree', 'prune']);
  }
}
