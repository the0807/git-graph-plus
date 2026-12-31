import { tildePath } from '../../../src/utils/path';
import { branchStore } from './stores/branches.svelte';
import type { BranchInWorktree } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';

/** The other worktree that has the local branch `ref`, for a modal to show. */
export function branchInWorktree(ref: string): BranchInWorktree | undefined {
  const worktree = branchStore.otherWorktreeOf(ref);
  return worktree && { ref, path: worktree.path, displayPath: tildePath(worktree.path, uiStore.homeDir), isMain: worktree.isMain };
}
