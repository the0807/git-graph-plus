import { describe, it, expect } from 'vitest';
import { swapUncommittedRow, windowLog } from '../log-window';
import type { Commit } from '../types';

function c(hash: string, parents: string[] = [], refs: Commit['refs'] = []): Commit {
  return {
    hash, abbreviatedHash: hash, parents, refs, subject: hash, body: '',
    author: { name: '', email: '', date: '' }, committer: { name: '', email: '', date: '' },
  };
}
const uncommitted = c('UNCOMMITTED');
const stash = (hash: string, base: string) => c(hash, [base], [{ type: 'stash', name: 'stash@{0}' }]);
const hashes = (list: Commit[]) => list.map(x => x.hash);

describe('windowLog', () => {
  it('counts only real commits against the limit', () => {
    // Everything was fetched (3 commits for a limit of 3), plus two synthetic rows.
    const result = windowLog([uncommitted, stash('s', 'c3'), c('c3', ['c2']), c('c2', ['c1']), c('c1')], 3);
    expect(result.hasMore).toBe(false);
    expect(hashes(result.commits)).toEqual(['UNCOMMITTED', 's', 'c3', 'c2', 'c1']);
  });

  it('reports more when the extra fetched commit is real, and cuts to the limit', () => {
    const result = windowLog([uncommitted, c('c3', ['c2']), c('c2', ['c1']), c('c1')], 2);
    expect(result.hasMore).toBe(true);
    expect(hashes(result.commits)).toEqual(['UNCOMMITTED', 'c3', 'c2']);
  });

  it('drops a stash row whose base commit was cut', () => {
    const result = windowLog([c('c3', ['c2']), stash('s', 'c2'), c('c2', ['c1']), c('c1')], 1);
    expect(hashes(result.commits)).toEqual(['c3']);
  });
});

describe('swapUncommittedRow', () => {
  const row = (subject: string): Commit => ({ ...c('UNCOMMITTED', ['c1']), subject });
  const log = () => [c('c1'), c('c0')];

  it('does nothing without a row before or after', () => {
    expect(swapUncommittedRow(log(), null)).toEqual({ change: 'none' });
  });

  it('does nothing when the row is unchanged', () => {
    expect(swapUncommittedRow([row('2 files'), ...log()], row('2 files'))).toEqual({ change: 'none' });
  });

  it('sends just the row when only its counts changed', () => {
    const next = row('3 files');
    const swap = swapUncommittedRow([row('2 files'), ...log()], next);
    expect(swap).toMatchObject({ change: 'row', row: next });
    expect(swap.change === 'row' && hashes(swap.commits)).toEqual(['UNCOMMITTED', 'c1', 'c0']);
  });

  it('sends the row when a file is staged, which keeps the total the same', () => {
    const counts = (staged: number, unstaged: number): Commit => ({ ...row('2 files'), uncommitted: { staged, unstaged } });
    const next = counts(1, 1);
    expect(swapUncommittedRow([counts(0, 2), ...log()], next)).toMatchObject({ change: 'row', row: next });
    expect(swapUncommittedRow([counts(1, 1), ...log()], counts(1, 1))).toEqual({ change: 'none' });
  });

  it('needs the whole log when the row appears or goes away', () => {
    const added = swapUncommittedRow(log(), row('1 file'));
    expect(added.change === 'log' && hashes(added.commits)).toEqual(['UNCOMMITTED', 'c1', 'c0']);
    const removed = swapUncommittedRow([row('1 file'), ...log()], null);
    expect(removed.change === 'log' && hashes(removed.commits)).toEqual(['c1', 'c0']);
  });
});
