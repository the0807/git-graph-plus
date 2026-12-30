import { describe, expect, it } from 'vitest';
import { parseStatusPorcelainZ, uncommittedFiles } from '../git-parser';
import type { RebaseInProgress, UncommittedChanges, WorktreeInfo } from '../types';
import { isUncommittedRow, isWorktreeRow, UNCOMMITTED_HASH, worktreeRowHash } from '../uncommitted';
import { changedWorktreeRows, insertWorktreeRows, worktreeRows } from '../worktree-rows';
import { commit } from './commit-fixture';

const worktree = (path: string, hash: string, over: Partial<WorktreeInfo> = {}): WorktreeInfo =>
  ({ path, hash, branch: path.slice(1), detached: false, locked: false, prunable: false, isMain: false, ...over });
const changes = (count: number): UncommittedChanges =>
  ({ staged: 0, unstaged: count, files: Array.from({ length: count }, (_, i) => ({ path: `f${i}`, status: 'M' })) });

describe('the hashes of uncommitted rows', () => {
  it('tells the rows of other worktrees from the open one\'s and from commits', () => {
    const row = worktreeRowHash('/work trees/a "b"');
    expect(row).not.toMatch(/[\s"]/);
    expect([row, UNCOMMITTED_HASH, 'abc123'].map(isWorktreeRow)).toEqual([true, false, false]);
    expect([row, UNCOMMITTED_HASH, 'abc123'].map(isUncommittedRow)).toEqual([true, true, false]);
  });
});

describe('worktreeRows', () => {
  it('has a row only for a worktree with changes', () => {
    const [a, b] = [worktree('/a', 'c1'), worktree('/b', 'c2')];
    const rows = worktreeRows([{ worktree: a, changes: changes(0) }, { worktree: b, changes: changes(12) }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].uncommitted).toEqual({ staged: 0, unstaged: 12, total: 12, modified: 12, added: 0, deleted: 0, worktree: { path: '/b', isMain: false, head: 'c2', name: 'b' } });
  });

  it('names a worktree without a branch by the one it rebases, else by its folder, and says why', () => {
    const detached = worktree('/x/tmp', 'c2', { branch: '', detached: true });
    const label = (w: WorktreeInfo, rebase: RebaseInProgress | null) => {
      const { name, state } = worktreeRows([{ worktree: w, changes: changes(1), rebase }])[0].uncommitted!.worktree!;
      return [name, state];
    };
    expect([
      label(worktree('/a', 'c1'), null),
      label(detached, null),
      label(detached, { branch: 'feature/x' }),
      label(detached, { branch: null }),
      // Read before it ended: the branch is checked out again.
      label(worktree('/a', 'c1'), { branch: 'feature/x' }),
    ]).toEqual([['a', undefined], ['tmp', 'detached'], ['feature/x', 'rebase'], ['tmp', 'rebase'], ['a', undefined]]);
  });
});

describe('insertWorktreeRows', () => {
  const [a, b, gone] = [worktree('/a', 'c1'), worktree('/b', 'c1'), worktree('/gone', 'c9')];
  const rows = worktreeRows([a, b, gone].map(w => ({ worktree: w, changes: changes(1) })));

  it('puts each right above its commit, and leaves out those of commits that are not there', () => {
    const list = [commit('c2', ['c1']), commit('c1')];
    expect(insertWorktreeRows(list, rows).map(c => c.hash)).toEqual(['c2', worktreeRowHash('/a'), worktreeRowHash('/b'), 'c1']);
  });

  it('gives the same list back when there is nothing to add', () => {
    const list = [commit('c2')];
    expect(insertWorktreeRows(list, rows)).toBe(list);
    expect(insertWorktreeRows(list, [])).toBe(list);
  });
});

describe('changedWorktreeRows', () => {
  const a = worktree('/a', 'c1');
  const rowsOf = (w: WorktreeInfo, count: number) => worktreeRows([{ worktree: w, changes: changes(count) }]);

  it('lists the rows with another count, and says when the graph has to change', () => {
    expect(changedWorktreeRows(rowsOf(a, 1), rowsOf(a, 1))).toEqual([]);
    expect(changedWorktreeRows(rowsOf(a, 1), rowsOf(a, 2))).toEqual(rowsOf(a, 2));
    expect(changedWorktreeRows(rowsOf(a, 1), [])).toBeNull();
    expect(changedWorktreeRows(rowsOf(a, 1), rowsOf({ ...a, hash: 'c2' }, 1))).toBeNull();
  });
});

describe('uncommittedFiles', () => {
  const read = (...records: string[]) => uncommittedFiles(parseStatusPorcelainZ(records.join('\0') + '\0'));

  it('lists the staged files first, and one with both kinds of changes twice', () => {
    expect(read('MM both', 'R  new', 'old', ' D gone', '?? fresh', '?? nested/')).toEqual([
      { path: 'both', status: 'M', staged: true }, { path: 'new', status: 'R', oldPath: 'old', staged: true },
      { path: 'both', status: 'M', staged: false }, { path: 'gone', status: 'D', staged: false },
      { path: 'fresh', status: 'A', staged: false }, { path: 'nested', status: 'N', staged: false },
    ]);
  });
});
