import * as path from 'path';
import { access } from 'fs/promises';
import type { GitService } from '../git/git-service';
import type { ConflictFileStatus, ConflictSource, PausableOperation } from '../git/types';
import { mayHaveOperationInProgress } from '../services/file-watcher-helpers';
import { resolveGitDirs } from '../git/git-dirs';

/**
 * The conflict UI's file list: every file `known` to have conflicted, marked
 * resolved unless it is still in `open` (the unmerged files now). Keeping the
 * first conflict's files lets a resolved one stay listed as resolved.
 */
export function conflictFileStatuses(known: readonly string[], open: readonly string[]): ConflictFileStatus[] {
  const stillOpen = new Set(open);
  return known.map(path => ({ path, resolved: !stillOpen.has(path) }));
}

/** What the repository says about a merge/rebase/... after a change on disk. */
export type ConflictState =
  /** Files still conflict: `files` is the set known before (or now), each marked. */
  | { kind: 'conflict'; operation: ConflictSource; files: ConflictFileStatus[]; known: string[] }
  /** Stopped with no conflict: a rebase at an `edit` step, or a cherry-pick or
   *  revert that still has something to apply. */
  | { kind: 'paused'; operation: PausableOperation }
  /** The conflict the panel knew of is over: the operation was completed or
   *  aborted elsewhere, or the last file conflicting with local changes staged. */
  | { kind: 'ended' }
  | { kind: 'none' };

/**
 * Read the conflict state, given the conflicted files the panel already
 * knows (`known`, empty outside a conflict). Without known conflicts and
 * without any of git's on-disk operation markers this spawns no git at all:
 * the watcher fires on every working-tree edit. For linked worktrees the
 * markers live in the worktree's resolved gitdir, not `<repo>/.git`.
 */
export async function readConflictState(
  git: Pick<GitService, 'getConflictFiles' | 'getOperationState'>,
  repoPath: string,
  known: string[],
): Promise<ConflictState> {
  const { gitDir, commonDir } = resolveGitDirs(repoPath);
  if (known.length === 0 && !(await mayHaveOperationInProgress(gitDir, commonDir))) return { kind: 'none' };

  const [conflictFiles, opState] = await Promise.all([git.getConflictFiles(), git.getOperationState()]);
  if (conflictFiles.length > 0) {
    const all = known.length > 0 ? known : conflictFiles;
    return { kind: 'conflict', operation: opState.type ?? 'local-changes', files: conflictFileStatuses(all, conflictFiles), known: all };
  }
  if (conflictFiles.length === 0 && opState.type === 'rebase') {
    const editPaused = await access(path.join(gitDir, 'rebase-merge', 'stopped-sha')).then(() => true, () => false);
    return editPaused ? { kind: 'paused', operation: 'rebase' } : { kind: 'none' };
  }
  if (conflictFiles.length === 0 && (opState.type === 'cherry-pick' || opState.type === 'revert')) {
    // A cherry-pick with nothing conflicting stopped at a commit that would be
    // empty. Not told for a revert: `revert --no-commit` leaves the same state.
    const stoppedEmpty = opState.type === 'cherry-pick' && known.length === 0;
    if (opState.betweenCommits || stoppedEmpty) return { kind: 'paused', operation: opState.type };
  }
  if (known.length > 0 && !opState.type) return { kind: 'ended' };
  return { kind: 'none' };
}
