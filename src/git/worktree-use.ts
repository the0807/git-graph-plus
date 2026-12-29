import type { WorktreeInfo } from './types';

/** The worktree other than the open one that has `branch` checked out: git
 *  refuses to check it out here too, or to delete it. It can be the main one,
 *  when a linked one is open. `current` is the open one's branch. */
export function otherWorktreeOf<T extends Pick<WorktreeInfo, 'branch'>>(branch: string, worktrees: readonly T[], current: string | undefined): T | undefined {
  return branch === current ? undefined : worktrees.find(w => w.branch === branch);
}
