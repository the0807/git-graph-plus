import { lastSegment } from '../utils/path';
import { changeCounts } from './change-counts';
import type { Commit, RebaseInProgress, UncommittedChanges, WorktreeInfo, WorktreeRow } from './types';
import { worktreeRowHash } from './uncommitted';

// The rows of what isn't committed in the other worktrees, each right above the
// commit its worktree has checked out.

/** Another worktree of the repository, and what it has that isn't committed. */
export interface WorktreeChanges {
  worktree: WorktreeInfo;
  changes: UncommittedChanges;
  /** The rebase in progress there, for one without a branch. */
  rebase?: RebaseInProgress | null;
}

/** What to call a worktree, and why it has no branch. */
function labelOf({ worktree, rebase }: WorktreeChanges): Pick<WorktreeRow, 'name' | 'state'> {
  if (worktree.branch) return { name: worktree.branch };
  return { name: rebase?.branch || lastSegment(worktree.path), state: rebase ? 'rebase' : 'detached' };
}

/** The rows of `list`. */
export function worktreeRows(list: readonly WorktreeChanges[]): Commit[] {
  return list.filter(({ changes }) => changes.files.length > 0).map((entry) => {
    const { worktree, changes } = entry;
    const counts = changeCounts(changes.files);
    const hash = worktreeRowHash(worktree.path);
    const row: WorktreeRow = {
      path: worktree.path,
      isMain: worktree.isMain,
      head: worktree.hash,
      ...labelOf(entry),
    };
    return {
      hash,
      abbreviatedHash: '',
      parents: [],
      refs: [],
      subject: `Uncommitted changes (${counts.total})`,
      body: '',
      uncommitted: { ...counts, worktree: row },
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

