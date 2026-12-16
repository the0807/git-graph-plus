import { parseWorktreeList } from './git-parser';
import type { WorktreeInfo } from './types';

/** The git access GitWorktrees needs, provided by GitService. */
export interface WorktreesGitHost {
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
      const raw = await this.git.exec(['worktree', 'list', '--porcelain']);
      return parseWorktreeList(raw);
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
