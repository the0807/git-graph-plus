import { currentRepoHost } from '../git/current-host';
import type { WorktreeInfo } from '../git/types';
import { logWarning } from './log';

/**
 * Resolve the default base folder for new worktrees: `<main-repo>-worktrees`,
 * located beside the resolved main worktree. Falls back to `fallbackPath` if
 * the main worktree cannot be determined.
 */
export async function resolveDefaultWorktreePath(
  gitService: { worktreeList(): Promise<WorktreeInfo[]> },
  fallbackPath: string,
): Promise<string> {
  let baseRepoPath = fallbackPath;
  try {
    const mainWorktree = (await gitService.worktreeList()).find(w => w.isMain);
    if (mainWorktree?.path) {
      baseRepoPath = mainWorktree.path;
    }
  } catch (err) {
    logWarning('failed to resolve main worktree path', err);
  }
  const { path } = currentRepoHost();
  return path.join(path.dirname(baseRepoPath), `${path.basename(baseRepoPath)}-worktrees`);
}
