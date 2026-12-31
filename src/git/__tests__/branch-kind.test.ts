import { describe, it, expect } from 'vitest';
import { findCurrentBranch, findLocalBranch, isLocalBranch, isRemoteBranch, remoteBranchParts } from '../branch-kind';
import { branchPairs } from '../branch-pairs';
import { parseBranches } from '../git-parser';
import { deleteRemoteBranchTarget } from '../upstream-ref';

const line = (ref: string, { current = false, upstream = '' } = {}) => [`${current ? '*' : ''}${ref}`, 'abc123', upstream, '', '', '', ''].join('\0');

describe('the kind of a branch', () => {
  // As git-svn makes them: right under refs/remotes/, of no remote.
  const branches = parseBranches([
    line('refs/heads/main', { current: true, upstream: 'refs/remotes/trunk' }),
    line('refs/remotes/trunk'), line('refs/remotes/team/fork/feat/x'),
  ].join('\n'), ['team/fork']);

  it('is remote for every ref under refs/remotes/', () => {
    expect(branches.filter(isLocalBranch).map(b => b.name)).toEqual(['main']);
    expect(branches.filter(isRemoteBranch).map(remoteBranchParts)).toEqual([{ remote: '', branch: 'trunk' }, { remote: 'team/fork', branch: 'feat/x' }]);
    expect(findLocalBranch(branches, 'trunk')).toBeUndefined();
    expect(findCurrentBranch(branches)?.name).toBe('main');
  });

  it('pairs a branch with one of no remote, and offers none to delete there', () => {
    expect(branchPairs(branches).get('refs/heads/main')).toBe('refs/remotes/trunk');
    expect(deleteRemoteBranchTarget('trunk', branches, ['team/fork'])).toBeNull();
  });
});
