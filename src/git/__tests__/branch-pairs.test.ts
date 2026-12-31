import { describe, expect, it } from 'vitest';
import { branchPairs } from '../branch-pairs';
import type { BranchInfo } from '../types';

const local = (name: string, upstream?: string): BranchInfo => ({ name, upstream, current: false, ahead: 0, behind: 0, hash: '' });
const remote = (on: string, name: string): BranchInfo => ({ name: `${on}/${name}`, remote: on, hash: '' });

describe('branchPairs', () => {
  it('pairs a branch with its upstream both ways, whatever its name', () => {
    expect(Object.fromEntries(branchPairs([local('trunk', 'up/main'), remote('up', 'main'), remote('up', 'x')]))).toEqual({
      'refs/heads/trunk': 'refs/remotes/up/main', 'refs/remotes/up/main': 'refs/heads/trunk',
    });
  });

  it('gives an upstream several branches track to the one of its name, or to none', () => {
    const main = remote('origin', 'main');
    const pairs = branchPairs([local('feat', 'origin/main'), local('main', 'origin/main'), main]);
    expect(pairs.get('refs/remotes/origin/main')).toBe('refs/heads/main');
    expect(pairs.has('refs/heads/feat')).toBe(false);
    expect(branchPairs([local('a', 'origin/main'), local('b', 'origin/main'), main]).size).toBe(0);
  });

  it('leaves out an upstream that is gone or is a local branch', () => {
    expect(branchPairs([local('a', 'origin/a'), local('b', 'a')]).size).toBe(0);
  });
});
