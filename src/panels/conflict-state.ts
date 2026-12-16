import * as path from 'path';
import { access } from 'fs/promises';
import type { GitService } from '../git/git-service';
import type { OperationType } from '../git/git-operation';
import { mayHaveOperationInProgress, resolveGitDirs } from '../services/file-watcher-helpers';

/** What the repository says about a merge/rebase/... after a change on disk. */
export type ConflictState =
  /** Files still conflict: `files` is the set known before (or now), each marked. */
  | { kind: 'conflict'; operation: OperationType; files: Array<{ path: string; resolved: boolean }>; known: string[] }
  /** A rebase stopped at an `edit` step, with no conflict. */
  | { kind: 'rebasePaused' }
  /** The operation the panel knew of was completed or aborted elsewhere. */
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
  if (conflictFiles.length > 0 && opState.type) {
    // Keep the files of the first conflict, so a resolved one stays listed as resolved.
    const all = known.length > 0 ? known : conflictFiles;
    const open = new Set(conflictFiles);
    return { kind: 'conflict', operation: opState.type, files: all.map(f => ({ path: f, resolved: !open.has(f) })), known: all };
  }
  if (conflictFiles.length === 0 && opState.type === 'rebase') {
    const editPaused = await access(path.join(gitDir, 'rebase-merge', 'stopped-sha')).then(() => true, () => false);
    return editPaused ? { kind: 'rebasePaused' } : { kind: 'none' };
  }
  if (known.length > 0 && !opState.type) return { kind: 'ended' };
  return { kind: 'none' };
}
