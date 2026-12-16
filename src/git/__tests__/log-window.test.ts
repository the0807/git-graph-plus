import { describe, it, expect } from 'vitest';
import { windowLog } from '../log-window';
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
