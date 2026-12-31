import { describe, it, expect } from 'vitest';
import { branchesToPush, commitsOnRemotes, computeBranchSets } from '../branch-sets';
import type { LocalBranch, Commit } from '../../types';

const person = { name: 'a', email: 'a@x', date: '2026-01-01' };
function commit(hash: string, parents: string[], refs: Commit['refs'] = []): Commit {
  return { hash, abbreviatedHash: hash, author: person, committer: person, subject: hash, body: '', parents, refs };
}
function branch(over: Partial<LocalBranch>): LocalBranch {
  return { name: 'main', current: true, ahead: 0, behind: 0, hash: '', ...over };
}

// History (newest first):  L2 - L1 (local, HEAD)   R1 (origin/main)
//                                \                 /
//                                 B ------------- (shared base)  - X (older)
const HEAD = [{ type: 'head' as const, name: 'main' }];
const ORIGIN = [{ type: 'remote-branch' as const, name: 'main', remote: 'origin' }];
const commits = [
  commit('L2', ['L1'], HEAD),
  commit('R1', ['B'], ORIGIN),
  commit('L1', ['B']),
  commit('B', ['X']),
  commit('X', []),
  commit('S', ['X']), // a side branch, on neither
];

describe('commitsOnRemotes', () => {
  it('has what any remote branch reaches', () => {
    expect([...commitsOnRemotes(commits)].sort()).toEqual(['B', 'R1', 'X']);
    expect(commitsOnRemotes([commit('L', [], HEAD)]).size).toBe(0);
  });
});

describe('computeBranchSets', () => {
  it('collects everything reachable from HEAD', () => {
    const sets = computeBranchSets(commits, branch({}));
    expect([...sets.currentBranchCommits].sort()).toEqual(['B', 'L1', 'L2', 'X']);
    expect(sets.currentBranchLocalOnly.size).toBe(0);
    expect(sets.currentBranchRemoteAhead.size).toBe(0);
  });

  it('splits off unpushed and unpulled commits against the upstream', () => {
    const sets = computeBranchSets(commits, branch({ upstream: 'origin/main', ahead: 2, behind: 1 }));
    expect([...sets.currentBranchLocalOnly].sort()).toEqual(['L1', 'L2']);
    expect([...sets.currentBranchRemoteAhead]).toEqual(['R1']);
  });

  it('skips the upstream walks when the branch is in sync or the upstream tip is not drawn', () => {
    expect(computeBranchSets(commits, branch({ upstream: 'origin/main' })).currentBranchLocalOnly.size).toBe(0);
    const gone = computeBranchSets(commits, branch({ upstream: 'fork/main', ahead: 2, behind: 1 }));
    expect(gone.currentBranchLocalOnly.size).toBe(0);
    expect(gone.currentBranchRemoteAhead.size).toBe(0);
  });

  it('finds the upstream tip when the remote name contains a slash', () => {
    const forked = commits.map(c => c.hash === 'R1'
      ? commit('R1', ['B'], [{ type: 'remote-branch', name: 'main', remote: 'my/fork' }])
      : c);
    const sets = computeBranchSets(forked, branch({ upstream: 'my/fork/main', ahead: 2, behind: 1 }));
    expect([...sets.currentBranchLocalOnly].sort()).toEqual(['L1', 'L2']);
    expect([...sets.currentBranchRemoteAhead]).toEqual(['R1']);
  });

  it('returns empty sets for no commits or no HEAD row', () => {
    expect(computeBranchSets([], branch({})).currentBranchCommits.size).toBe(0);
    expect(computeBranchSets([commit('A', [])], null).currentBranchCommits.size).toBe(0);
  });
});

describe('branchesToPush', () => {
  const local = (name: string) => [{ type: 'branch' as const, name }];

  it('finds the branches above a commit, also through one that is listed twice', () => {
    // A stash's commit with a branch on it has its stash row and its own.
    const listed = [
      commit('T', ['S'], local('top')), commit('S', ['A']), commit('O', ['Z'], local('other')), commit('S', ['A'], local('twice')), commit('A', []),
    ];
    const branches = ['top', 'other', 'twice'].map(name => branch({ name }));
    expect(branchesToPush('A', listed, branches)).toEqual(['top', 'twice']);
    expect(branchesToPush('T', listed, branches)).toEqual(['top']);
    expect(branchesToPush('gone', listed, branches)).toEqual([]);
  });
});
