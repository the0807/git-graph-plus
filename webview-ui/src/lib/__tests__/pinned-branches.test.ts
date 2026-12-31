import { beforeEach, describe, expect, it } from 'vitest';
import { pinItems } from '../pinned-branches';
import { branchStore } from '../stores/branches.svelte';
import { commitStore } from '../stores/commits.svelte';
import { uiStore } from '../stores/ui.svelte';
import type { LocalBranch, RemoteBranch } from '../types';

const [a, b, c] = ['refs/heads/a', 'refs/remotes/origin/b', 'refs/heads/c'];
const branch = (name: string): LocalBranch => ({ name, current: false, ahead: 0, behind: 0, hash: name });
const remoteBranch = (name: string, remote: string): RemoteBranch => ({ name, remote, hash: name });
const labels = (ref: string) => pinItems(ref).map(i => i.label);
function sent(ref: string, label: string): unknown {
  globalThis.__postedMessages = [];
  pinItems(ref).find(i => i.label === label)!.action();
  return globalThis.__postedMessages.map(m => m.data);
}
const pinned = (...branches: string[]) => [{ type: 'setPinnedBranches', payload: { branches } }];

describe('pinItems', () => {
  beforeEach(() => {
    uiStore.slice = null;
    branchStore.branches = [branch('a'), remoteBranch('origin/b', 'origin'), branch('c')];
    commitStore.pinnedBranches = [a, b, c];
  });

  it('pins a branch to the right of the pinned ones', () => {
    commitStore.pinnedBranches = [a, b];
    expect(labels(c)).toEqual(['Pin to Left']);
    expect(sent(c, 'Pin to Left')).toEqual(pinned(a, b, c));
  });

  it('offers only the moves there is room for', () => {
    expect(labels(a)).toEqual(['Unpin', 'Move Right']);
    expect(labels(b)).toEqual(['Unpin', 'Move Left', 'Move Right']);
    expect(labels(c)).toEqual(['Unpin', 'Move Left']);
    commitStore.pinnedBranches = [a];
    expect(labels(a)).toEqual(['Unpin']);
  });

  it('unpins and moves one place', () => {
    expect(sent(b, 'Unpin')).toEqual(pinned(a, c));
    expect(sent(b, 'Move Left')).toEqual(pinned(b, a, c));
    expect(sent(b, 'Move Right')).toEqual(pinned(a, c, b));
  });

  it('does not trade places with a deleted branch', () => {
    branchStore.branches = [branch('a'), branch('c')];
    expect(sent(c, 'Move Left')).toEqual(pinned(c, a));
  });

  it('treats a branch and its upstream as one', () => {
    branchStore.branches = [branch('a'), { ...branch('b'), upstream: 'origin/b' }, remoteBranch('origin/b', 'origin'), branch('c')];
    expect(labels('refs/heads/b')).toEqual(['Unpin', 'Move Left', 'Move Right']);
    expect(sent('refs/heads/b', 'Move Left')).toEqual(pinned(b, a, c));
    expect(sent('refs/heads/b', 'Unpin')).toEqual(pinned(a, c));
    // Both, from before one tracked the other.
    commitStore.pinnedBranches = [b, 'refs/heads/b', a];
    expect(sent(a, 'Move Left')).toEqual(pinned(a, b));
  });

  it('offers nothing in a slice, which the normal graph would replace', () => {
    uiStore.slice = { hash: 'x' };
    expect(pinItems(a)).toEqual([]);
  });
});
