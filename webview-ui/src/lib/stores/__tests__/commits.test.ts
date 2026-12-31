import { packPaths } from '../../../../../src/git/graph-paths';
import { describe, it, expect, beforeEach } from 'vitest';
import { commitStore } from '../commits.svelte';
import type { Commit, CommitGraphData } from '../../types';

function makeCommit(hash: string): Commit {
  return {
    hash,
    abbreviatedHash: hash.substring(0, 7),
    author: { name: 'A', email: 'a@x', date: '2024-01-01' },
    committer: { name: 'A', email: 'a@x', date: '2024-01-01' },
    subject: `c ${hash}`,
    body: '',
    parents: [],
    refs: [],
  };
}

const emptyData: CommitGraphData = { commits: [] };

beforeEach(() => {
  commitStore.setData(emptyData);
  commitStore.setLoading(false);
  commitStore.setLoadingMore(false);
});

describe('commitStore.setData', () => {
  it('clears loading flags after data arrives', () => {
    commitStore.setLoading(true);
    commitStore.setLoadingMore(true);
    commitStore.setData(emptyData);
    expect(commitStore.loading).toBe(false);
    expect(commitStore.loadingMore).toBe(false);
  });

  it('preserves currentLimit when omitted from payload (do not reset paging on refresh)', () => {
    commitStore.setData({ ...emptyData, currentLimit: 500 });
    commitStore.setData(emptyData); // refresh with no currentLimit
    expect(commitStore.currentLimit).toBe(500);
  });

  it('keeps the view-state maps as sent, unproxied (a deep proxy tracks every missed hash)', () => {
    const graphParents = { b: ['z'] };
    const collapsedCount = { a: 2 };
    const simplifiedCount = { b: 3 };
    commitStore.setData({ commits: [makeCommit('a'), makeCommit('b')], graphParents, collapsedCount, simplifiedCount });
    expect(commitStore.graphParents).toBe(graphParents);
    expect(commitStore.collapsedCount).toBe(collapsedCount);
    expect(commitStore.simplifiedCount).toBe(simplifiedCount);
    expect(commitStore.graphCommits.map(c => c.parents)).toEqual([[], ['z']]);
  });

  it('defaults optional graph fields to []', () => {
    commitStore.setData({ commits: [] });
    expect(commitStore.paths).toBeNull();
    expect(commitStore.links).toEqual([]);
    expect(commitStore.dots.x).toEqual([]);
    expect(commitStore.commitLeftMargin).toEqual([]);
  });

  it('clears notGitRepo flag whenever data arrives', () => {
    commitStore.notGitRepo = true;
    commitStore.setData(emptyData);
    expect(commitStore.notGitRepo).toBe(false);
  });
});

describe('commitStore lookups', () => {
  beforeEach(() => {
    commitStore.setData({
      commits: [makeCommit('aaa'), makeCommit('bbb')],
    });
  });

  it('getCommit finds by hash', () => {
    expect(commitStore.getCommit('bbb')?.hash).toBe('bbb');
  });

  it('getCommit returns undefined for unknown hash', () => {
    expect(commitStore.getCommit('zzz')).toBeUndefined();
  });

  it('rebuilds lookup indexes when setData is called again (stale entries must vanish)', () => {
    expect(commitStore.getCommit('aaa')?.hash).toBe('aaa');
    commitStore.setData({ commits: [makeCommit('ccc')] });
    expect(commitStore.getCommit('aaa')).toBeUndefined();
    expect(commitStore.getCommit('ccc')?.hash).toBe('ccc');
  });

  it('rows gives the row of each commit', () => {
    expect([...commitStore.rows]).toEqual([['aaa', 0], ['bbb', 1]]);
  });
});

describe('commitStore.headHash', () => {
  it('returns the hash of the commit carrying a head ref', () => {
    const head = makeCommit('h1');
    head.refs = [{ type: 'head', name: 'HEAD' }];
    commitStore.commits = [makeCommit('h0'), head];
    expect(commitStore.headHash).toBe('h1');
  });

  it('returns null when no commit carries a head ref', () => {
    commitStore.commits = [makeCommit('h0'), makeCommit('h1')];
    expect(commitStore.headHash).toBeNull();
  });
});

describe('commitStore graph view state (#95)', () => {
  it('takes simplify, fold counts and hidden hashes from the payload', () => {
    commitStore.setData({
      commits: [makeCommit('M')],
      simplifyGraph: true,
      collapsedCount: { M: 2 },
      hiddenHashes: ['f1', 'f2'],
      simplifiedCount: { M: 3 },
    });
    expect(commitStore.simplifiedCount).toEqual({ M: 3 });
    expect(commitStore.simplifyGraph).toBe(true);
    expect(commitStore.collapsedCount).toEqual({ M: 2 });
    expect(commitStore.hiddenHashes.has('f1')).toBe(true);
  });

  it('defaults fold data and keeps simplify when a payload omits them', () => {
    commitStore.setData({ commits: [], simplifyGraph: true, hiddenHashes: ['x'] });
    commitStore.setData(emptyData);
    // A pinned (Show in Graph) payload carries no view state: the toggle keeps
    // showing the mode the extension still has on.
    expect(commitStore.simplifyGraph).toBe(true);
    expect(commitStore.collapsedCount).toEqual({});
    expect(commitStore.hiddenHashes.size).toBe(0);
    expect(commitStore.simplifiedCount).toEqual({});
  });
});

describe('commitStore.graphCommits (#95)', () => {
  it('applies graphParents for topology and keeps real parents on commits', () => {
    const a = { ...makeCommit('a'), parents: ['b'] };
    const d = makeCommit('d');
    commitStore.setData({ commits: [a, d], graphParents: { a: ['d'] } });
    expect(commitStore.commits[0].parents).toEqual(['b']);
    expect(commitStore.graphCommits[0].parents).toEqual(['d']);
    expect(commitStore.graphCommits[1]).toBe(commitStore.commits[1]);
  });
});

describe('commitStore view-only payloads and ensureVisible (#95)', () => {
  it('a view-only payload leaves loading flags alone', () => {
    commitStore.setLoadingMore(true);
    commitStore.setData({ commits: [], viewOnly: true });
    expect(commitStore.loadingMore).toBe(true);
    commitStore.setData(emptyData);
    expect(commitStore.loadingMore).toBe(false);
  });

  it('ensureVisible runs at once for a visible commit', () => {
    commitStore.setData({ commits: [makeCommit('a')] });
    globalThis.__postedMessages = [];
    let ran = 0;
    commitStore.ensureVisible('a', () => ran++);
    expect(ran).toBe(1);
    expect(globalThis.__postedMessages).toHaveLength(0);
  });

  it('ensureVisible unhides first, then runs once the commit shows', () => {
    commitStore.setData({ commits: [makeCommit('a')], hiddenHashes: ['b'] });
    globalThis.__postedMessages = [];
    let ran = 0;
    commitStore.ensureVisible('b', () => ran++);
    expect(globalThis.__postedMessages.map(m => m.data)).toEqual([{ type: 'revealHidden', payload: { hash: 'b' } }]);
    expect(ran).toBe(0);
    commitStore.setData({ commits: [makeCommit('a'), makeCommit('b')] });
    expect(ran).toBe(1);
  });

  it('drops a pending jump when the next payload still hides it, so it never fires late', () => {
    commitStore.setData({ commits: [makeCommit('a')], hiddenHashes: ['b'] });
    let ran = 0;
    commitStore.ensureVisible('b', () => ran++);
    commitStore.setData({ commits: [makeCommit('a')], hiddenHashes: ['b'] });
    commitStore.setData({ commits: [makeCommit('a'), makeCommit('b')] });
    expect(ran).toBe(0);
  });
});

describe('commitStore.hasUncommitted', () => {
  it('tells whether the shown log has the uncommitted row', () => {
    commitStore.setData({ commits: [makeCommit('UNCOMMITTED'), makeCommit('a')] });
    expect(commitStore.hasUncommitted).toBe(true);
    commitStore.setData({ commits: [makeCommit('a')] });
    expect(commitStore.hasUncommitted).toBe(false);
  });
});

describe('commitStore.replaceUncommittedRow', () => {
  it('swaps the top uncommitted row and keeps the graph', () => {
    const paths = packPaths([{ points: [-2, 0], color: 0 }]);
    commitStore.setData({ commits: [makeCommit('UNCOMMITTED'), makeCommit('a')], paths });
    const row = { ...makeCommit('UNCOMMITTED'), subject: 'Uncommitted changes (2)' };
    const { rows } = commitStore;
    commitStore.replaceUncommittedRow(row);
    // No row moved: with 100k commits, a new index would be made on every save.
    expect(commitStore.rows).toBe(rows);
    expect(commitStore.commits.map(c => c.subject)).toEqual(['Uncommitted changes (2)', 'c a']);
    expect(commitStore.getCommit('UNCOMMITTED')).toBe(row);
    expect(commitStore.paths).toBe(paths);
  });

  it('leaves a log without that row (a pinned slice) alone', () => {
    commitStore.setData({ commits: [makeCommit('a')] });
    const before = commitStore.commits;
    commitStore.replaceUncommittedRow(makeCommit('UNCOMMITTED'));
    expect(commitStore.commits).toBe(before);
  });
});
