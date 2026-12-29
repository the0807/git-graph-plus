import { lastSegment } from '../utils/path';
import type { Commit, UncommittedChanges, WorktreeInfo, WorktreeRow } from './types';
import { worktreeRowHash } from './uncommitted';

// The rows of what isn't committed in the other worktrees, each right above the
// commit its worktree has checked out.

/** Another worktree of the repository, and what it has that isn't committed. */
export interface WorktreeChanges {
  worktree: WorktreeInfo;
  changes: UncommittedChanges;
}

/** The rows of `list`, where `others` are all of the other worktrees: with a
 *  second one on its commit, a row has to say which it is about. */
export function worktreeRows(list: readonly WorktreeChanges[], others: readonly WorktreeInfo[]): Commit[] {
  const onCommit = new Map<string, number>();
  for (const { hash } of others) onCommit.set(hash, (onCommit.get(hash) ?? 0) + 1);
  return list.filter(({ changes }) => changes.staged + changes.unstaged > 0).map(({ worktree, changes }) => {
    const hash = worktreeRowHash(worktree.path);
    const row: WorktreeRow = {
      path: worktree.path,
      isMain: worktree.isMain,
      head: worktree.hash,
      name: worktree.branch || lastSegment(worktree.path),
      ambiguous: worktree.branch === '' || (onCommit.get(worktree.hash) ?? 0) > 1,
    };
    return {
      hash,
      abbreviatedHash: '',
      parents: [],
      refs: [],
      subject: `Uncommitted changes (${changes.staged + changes.unstaged})`,
      body: '',
      uncommitted: { staged: changes.staged, unstaged: changes.unstaged, worktree: row },
      author: { name: '', email: '', date: '' },
      committer: { name: '', email: '', date: '' },
    };
  });
}

/** `commits` with the rows whose commit is among them; the same list without any. */
export function insertWorktreeRows(commits: Commit[], rows: readonly Commit[]): Commit[] {
  if (rows.length === 0) return commits;
  const above = new Map<string | undefined, Commit[]>();
  for (const row of rows) {
    const head = row.uncommitted?.worktree?.head;
    const here = above.get(head);
    if (here) here.push(row);
    else above.set(head, [row]);
  }
  const out: Commit[] = [];
  for (const commit of commits) {
    const here = above.get(commit.hash);
    if (here) {
      out.push(...here);
      // A commit can be listed twice (a branch on a stash's commit).
      above.delete(commit.hash);
    }
    out.push(commit);
  }
  return out.length === commits.length ? commits : out;
}

/** What the layout of the graph depends on, of these rows. */
export const worktreeRowsKey = (rows: readonly Commit[]): string =>
  rows.map(row => `${row.hash}@${row.uncommitted?.worktree?.head}`).join(' ');

/** The rows of `after` that say something else than in `before`, when all else
 *  is the same; null when a row came, went or moved to another commit. */
export function changedWorktreeRows(before: readonly Commit[], after: readonly Commit[]): Commit[] | null {
  if (worktreeRowsKey(before) !== worktreeRowsKey(after)) return null;
  return after.filter((row, i) => JSON.stringify(row) !== JSON.stringify(before[i]));
}

