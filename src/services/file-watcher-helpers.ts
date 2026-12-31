import * as path from 'path';
import { BISECT_MARKER } from '../git/git-bisect';
import type { RepoHost } from '../git/repo-host';
import { OPERATION_MARKERS } from '../git/git-operation';
import type { RepoChange } from '../git/types';
import type { RefreshScope } from '../panels/refresh-queue';

/**
 * Classifies a filesystem change inside a git directory. Probes against both
 * the per-worktree gitDir and the shared commonDir so the classification works
 * regardless of which dir the changed path actually lives in.
 *
 * Return values:
 *   - 'refs'      — HEAD / refs/** / packed-refs / reftable / worktrees / config / the stash list / a bisect
 *   - 'status'    — index
 *   - 'operation' — MERGE_HEAD / REBASE_HEAD
 *   - 'ignore'    — git lockfiles (`*.lock`)
 *   - 'unknown'   — anything else
 */
export function classifyPath(
  changedPath: string,
  gitDir: string,
  commonDir: string,
): RepoChange | 'ignore' {
  // git writes every ref update to `<name>.lock` and renames it into place, so
  // a real change also fires an event for the final file. The lock alone means
  // nothing moved: a no-op `git fetch` (e.g. VS Code's autofetch) still creates
  // and deletes refs/remotes/<remote>/HEAD.lock, which used to force a full
  // refresh on every fetch. Ref names can't end in `.lock`, so nothing is lost.
  if (changedPath.endsWith('.lock')) {
    return 'ignore';
  }

  const fromGitDir = path.relative(gitDir, changedPath);
  const fromCommonDir = path.relative(commonDir, changedPath);
  const relativePath = !fromGitDir.startsWith('..') ? fromGitDir : fromCommonDir;

  // Match the directory itself or a path inside it — `startsWith('refs')`
  // alone also matched siblings like `refspec` or `worktrees-foo`, triggering
  // spurious refresh classifications.
  const isInDir = (dir: string) => relativePath === dir || relativePath.startsWith(dir + path.sep);

  if (relativePath === 'HEAD' || isInDir('refs') || relativePath === 'packed-refs' || isInDir('reftable') || isInDir('worktrees')) {
    return 'refs';
  }
  if (relativePath === path.join('logs', 'refs', 'stash')) {
    return 'refs';
  }
  if (relativePath === 'index') {
    return 'status';
  }
  if (relativePath === 'MERGE_HEAD' || relativePath === 'REBASE_HEAD') {
    return 'operation';
  }
  // Where a bisect stands is read along with the refs.
  if (relativePath === 'config' || relativePath === BISECT_MARKER) {
    return 'refs';
  }
  return 'unknown';
}

/**
 * Whether the repo may have a merge, rebase, cherry-pick, revert or squash in
 * progress, from the files git keeps while one runs (OPERATION_MARKERS), so a
 * caller can skip the git calls that tell which one. With the reftable
 * backend the operation heads are refs, not files, so the answer there is
 * always yes.
 */
export async function mayHaveOperationInProgress(host: RepoHost, gitDir: string, commonDir: string): Promise<boolean> {
  const markers = [
    ...OPERATION_MARKERS.map(m => host.path.join(gitDir, m)),
    host.path.join(commonDir, 'reftable'),
  ];
  const found = await Promise.all(markers.map(m => host.exists(m)));
  return found.some(Boolean);
}

/**
 * How much a change makes the panel read again.
 *
 * 'status' and 'operation' leave the refs alone: only the "Uncommitted
 * changes" row can differ. A merge that starts or is aborted changes the files
 * too, and the watchers report the two as one 'operation'.
 */
export function refreshScopeFor(what: RepoChange): RefreshScope {
  return what === 'status' || what === 'operation' ? 'status' : 'full';
}

/** One change in the built-in git extension's repository state. */
export interface ScmChangeLike {
  uri: { fsPath: string };
  status: number;
}

/** The parts of the built-in git extension's repository state we compare. */
export interface ScmStateLike {
  indexChanges: readonly ScmChangeLike[];
  workingTreeChanges: readonly ScmChangeLike[];
  mergeChanges: readonly ScmChangeLike[];
  untrackedChanges?: readonly ScmChangeLike[];
}

/**
 * A string that changes exactly when the Source Control change list does.
 * The built-in git extension fires `state.onDidChange` after every `git status`
 * it runs, including the ones our own git commands provoke by touching the
 * index; comparing this signature keeps those no-op runs from refreshing the
 * graph again (and looping back into another `git status`).
 */
export function scmStateSignature(state: ScmStateLike): string {
  const entries: string[] = [];
  const add = (group: string, changes: readonly ScmChangeLike[] | undefined) => {
    for (const c of changes ?? []) entries.push(`${group}${c.status}:${c.uri.fsPath}`);
  };
  add('I', state.indexChanges);
  add('W', state.workingTreeChanges);
  add('M', state.mergeChanges);
  add('U', state.untrackedChanges);
  return entries.sort().join('\n');
}
