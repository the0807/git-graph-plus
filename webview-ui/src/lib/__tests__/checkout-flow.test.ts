import { describe, it, expect, vi, beforeEach } from 'vitest';

const dirty = vi.hoisted(() => ({ request: vi.fn<() => Promise<boolean>>() }));
vi.mock('../utils/dirty-check', () => ({ requestDirtyState: dirty.request }));

import { checkoutBranch, checkoutBranchOf, checkoutRemoteBranch, checkoutDetached, checkoutTag, checkoutRefBadge } from '../checkout-flow';
import { branchStore } from '../stores/branches.svelte';
import { checkoutProgress } from '../stores/checkout-progress.svelte';
import { commitStore } from '../stores/commits.svelte';
import { modalStore } from '../stores/modals.svelte';
import { uiStore } from '../stores/ui.svelte';
import type { BranchInfo, LocalBranch, WorktreeInfo } from '../types';

function branch(name: string, over: Partial<LocalBranch> = {}): LocalBranch {
  return { name, current: false, hash: 'abc', ahead: 0, behind: 0, ...over };
}

function setBranches(branches: BranchInfo[], worktrees: WorktreeInfo[] = []) {
  branchStore.setData({ head: { detached: false, hash: '' }, branches, tags: [], remotes: [], stashes: [], worktrees });
}

const posted = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload?: Record<string, unknown> });
const flush = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => {
  globalThis.__postedMessages = [];
  modalStore.closeAll();
  dirty.request.mockReset();
  setBranches([]);
  commitStore.setData({ commits: [] });
});

describe('checkoutBranch', () => {
  it('checks out at once on a clean tree', async () => {
    setBranches([branch('feature')]);
    dirty.request.mockResolvedValue(false);
    checkoutBranch('feature');
    await flush();
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'feature', pullAfter: false } }]);
  });

  it('has the branch\'s badge say so when it takes a while', async () => {
    vi.useFakeTimers();
    try {
      setBranches([branch('feature')]);
      checkoutBranch('feature', false, { localChanges: 'keep' });
      vi.advanceTimersByTime(200);
      expect(checkoutProgress.isFor({ type: 'branch', name: 'feature' })).toBe(true);
    } finally {
      checkoutProgress.clear();
      vi.useRealTimers();
    }
  });

  it('asks how to handle local changes on a dirty tree', async () => {
    setBranches([branch('feature')]);
    commitStore.setData({ commits: [{ hash: 'c1', abbreviatedHash: 'c1', subject: '', body: '', parents: [], refs: [{ type: 'branch', name: 'feature' }], author: { name: '', email: '', date: '' }, committer: { name: '', email: '', date: '' } }] });
    dirty.request.mockResolvedValue(true);
    checkoutBranch('feature');
    await flush();
    // The branch asked for is preselected, not the commit's first one.
    expect(modalStore.checkoutCommit).toEqual({ show: true, hash: 'c1', detached: false, preferred: 'feature' });
    expect(posted()).toEqual([]);
  });

  it('does nothing without a dirty-state reply', async () => {
    dirty.request.mockRejectedValue(new Error('timeout'));
    checkoutBranch('feature');
    await flush();
    expect(posted()).toEqual([]);
    expect(modalStore.anyOpen).toBe(false);
  });

  it('offers a fast-forward for a branch behind its upstream, carrying the dirty choice', () => {
    setBranches([branch('main', { behind: 2, upstream: 'origin/main' })]);
    checkoutBranch('main', false, { localChanges: 'stash' });
    expect(modalStore.fastForward).toEqual({ show: true, localBranch: 'main', remote: 'origin/main', dirtyPayload: { localChanges: 'stash' }, checkout: true });
  });

  it('asks about local changes before offering the fast-forward', async () => {
    setBranches([branch('main', { behind: 2, upstream: 'origin/main' })]);
    dirty.request.mockResolvedValue(true);
    checkoutBranch('main');
    expect(modalStore.fastForward.show).toBe(false);
    await flush();
    expect(modalStore.checkoutCommit).toMatchObject({ show: true, preferred: 'main' });
    expect(modalStore.fastForward.show).toBe(false);
  });

  it('offers the fast-forward on a clean tree, checking the branch out', async () => {
    setBranches([branch('main', { behind: 2, upstream: 'origin/main' })]);
    dirty.request.mockResolvedValue(false);
    checkoutBranch('main');
    await flush();
    expect(modalStore.fastForward).toMatchObject({ show: true, localBranch: 'main', dirtyPayload: {}, checkout: true });
  });

  it('skips the fast-forward offer when asked and posts the handled dirty choice', () => {
    setBranches([branch('main', { behind: 2, upstream: 'origin/main' })]);
    checkoutBranch('main', false, { localChanges: 'stash' }, true);
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'main', pullAfter: false, localChanges: 'stash' } }]);
  });

  it('blocks a branch checked out in another worktree', () => {
    uiStore.homeDir = '/home/u';
    setBranches([branch('feature')], [{ path: '/home/u/wt', hash: 'h', branch: 'feature', detached: false, locked: false, prunable: false, isMain: false }]);
    checkoutBranch('feature');
    expect(modalStore.worktreeBlocked).toEqual({ show: true, branches: [{ ref: 'feature', path: '/home/u/wt', displayPath: '~/wt', isMain: false }] });
  });
});

describe('checkoutBranchOf', () => {
  const wt = (name: string) => ({ path: `/wt/${name}`, hash: 'h', branch: name, detached: false, locked: false, prunable: false, isMain: false });
  beforeEach(() => {
    dirty.request.mockResolvedValue(false);
    setBranches(['a', 'b', 'used1', 'used2'].map(name => branch(name)), [wt('used1'), wt('used2')]);
  });

  it('checks out the only branch that no other worktree has', async () => {
    checkoutBranchOf('abc', ['used1', 'a', 'used2']);
    await flush();
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'a', pullAfter: false } }]);
    expect(modalStore.checkoutCommit.show || modalStore.worktreeBlocked.show).toBe(false);
  });

  it('asks which of several', () => {
    checkoutBranchOf('abc', ['a', 'used1', 'b']);
    expect(modalStore.checkoutCommit).toMatchObject({ show: true, hash: 'abc' });
  });

  it('offers to open the worktrees when they have all of them', () => {
    checkoutBranchOf('abc', ['used1', 'used2']);
    expect(modalStore.worktreeBlocked.branches.map(b => [b.ref, b.path])).toEqual([['used1', '/wt/used1'], ['used2', '/wt/used2']]);
    expect(modalStore.checkoutCommit.show).toBe(false);
  });
});

describe('checkoutBranch from a linked worktree', () => {
  it('blocks the main worktree\'s branch, and goes on with the branch left there before', async () => {
    const wt = (path: string, name: string, isMain: boolean) => ({ path, hash: 'h', branch: name, detached: false, locked: false, prunable: false, isMain });
    setBranches([branch('main'), branch('feature', { current: true }), branch('dev')], [wt('/repo', 'main', true), wt('/wt', 'feature', false)]);
    expect([...branchStore.worktreeBranches.keys()]).toEqual(['main']);
    checkoutBranch('main');
    expect(modalStore.worktreeBlocked).toMatchObject({ show: true, branches: [{ ref: 'main', path: '/repo', isMain: true }] });
    modalStore.closeWorktreeBlocked();
    // The list of worktrees comes later than the checked out branch.
    branchStore.moveHead([branch('main'), branch('feature'), branch('dev', { current: true })], { detached: false, hash: 'h' });
    dirty.request.mockResolvedValue(false);
    checkoutBranch('feature');
    await flush();
    expect(modalStore.worktreeBlocked.show).toBe(false);
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'feature', pullAfter: false } }]);
  });
});

describe('checkoutRemoteBranch', () => {
  it('checks out the local branch tracking it', async () => {
    setBranches([branch('mine', { upstream: 'origin/feature' })]);
    dirty.request.mockResolvedValue(false);
    checkoutRemoteBranch('origin/feature', 'feature');
    await flush();
    expect(posted()[0].payload!.ref).toBe('mine');
  });

  it('offers to create a local branch when none exists', async () => {
    dirty.request.mockResolvedValue(true);
    checkoutRemoteBranch('origin/feature', 'feature');
    await flush();
    expect(modalStore.checkoutRemote).toMatchObject({ show: true, remoteName: 'origin/feature', localName: 'feature', dirty: true });
  });
});

describe('the remote branch of the current one, with local changes', () => {
  const current = (over: Partial<LocalBranch>) => {
    setBranches([branch('develop', { current: true, upstream: 'origin/develop', ...over }), branch('other')]);
    dirty.request.mockResolvedValue(true);
  };

  it('is fast-forwarded to when the branch only lacks commits', async () => {
    current({ behind: 2 });
    checkoutRemoteBranch('origin/develop', 'develop');
    await flush();
    expect(modalStore.fastForward).toMatchObject({ show: true, localBranch: 'develop', remote: 'origin/develop' });
    expect(modalStore.checkoutCommit.show).toBe(false);
  });

  it.each([{ ahead: 1 }, { ahead: 1, behind: 2 }])('leaves the branch checked out at %o, without a modal', async (over) => {
    current(over);
    checkoutRefBadge({ type: 'remote-branch', remote: 'origin', name: 'develop' });
    await flush();
    expect(modalStore.anyOpen).toBe(false);
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'develop', pullAfter: false } }]);
  });
});

describe('a remote branch that several local ones track', () => {
  const tracking = (name: string, over: Partial<LocalBranch> = {}) => branch(name, { upstream: 'origin/develop', ...over });
  const doubleClick = () => checkoutRefBadge({ type: 'remote-branch', name: 'develop', remote: 'origin' });

  it('asks which one, starting at the one named like it and leaving out the current one', () => {
    setBranches([tracking('ahead', { ahead: 1, behind: 1 }), tracking('develop', { behind: 1 }), tracking('mine', { current: true, ahead: 1 }), branch('main')]);
    const asked = (dirtyPayload: object) => {
      expect(modalStore.checkoutCommit).toMatchObject({ show: true, preferred: 'develop', tracking: { remote: 'origin/develop', branches: ['ahead', 'develop'], dirtyPayload } });
      expect(modalStore.fastForward.show).toBe(false);
      modalStore.closeAll();
    };
    doubleClick();
    asked({});
    checkoutRemoteBranch('origin/develop', 'develop', { localChanges: 'stash' });
    asked({ localChanges: 'stash' });
  });

  it('takes the current one without asking when it only lacks commits', () => {
    setBranches([tracking('develop'), tracking('mine', { current: true, behind: 1 })]);
    doubleClick();
    expect(modalStore.checkoutCommit.show).toBe(false);
    expect(modalStore.fastForward).toMatchObject({ show: true, localBranch: 'mine', remote: 'origin/develop' });
  });

  it('offers only those that no other worktree has', () => {
    const wt = (name: string) => ({ path: `/wt/${name}`, hash: 'h', branch: name, detached: false, locked: false, prunable: false, isMain: false });
    const branches = [tracking('develop', { behind: 1 }), tracking('used', { behind: 1 })];
    setBranches(branches, [wt('used')]);
    doubleClick();
    expect(modalStore.fastForward).toMatchObject({ show: true, localBranch: 'develop', checkout: false });
    modalStore.closeAll();
    setBranches(branches, [wt('used'), wt('develop')]);
    doubleClick();
    expect(modalStore.worktreeBlocked.branches.map(b => b.ref)).toEqual(['develop', 'used']);
  });

  it('checks out a branch with commits of its own, which git would not fast-forward', async () => {
    setBranches([tracking('diverged', { ahead: 1, behind: 1 })]);
    dirty.request.mockResolvedValue(false);
    doubleClick();
    await flush();
    expect(modalStore.fastForward.show).toBe(false);
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'diverged', pullAfter: false } }]);
  });
});

describe('checkoutRefBadge', () => {
  it('offers a fast-forward of the branch tracking a remote badge, in place', () => {
    setBranches([branch('main', { behind: 1, upstream: 'origin/main' })]);
    expect(checkoutRefBadge({ type: 'remote-branch', name: 'main', remote: 'origin' })).toBe(true);
    expect(modalStore.fastForward).toMatchObject({ show: true, localBranch: 'main', remote: 'origin/main', checkout: false });
  });

  it('checks out the tracking branch of a remote badge that has nothing to fast-forward', async () => {
    setBranches([branch('main', { upstream: 'origin/main' })]);
    dirty.request.mockResolvedValue(false);
    checkoutRefBadge({ type: 'remote-branch', name: 'main', remote: 'origin' });
    await flush();
    expect(modalStore.fastForward.show).toBe(false);
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'main', pullAfter: false } }]);
  });

  it('fast-forwards a remote badge\'s tracking branch in the worktree that has it, which is offered to open when there is nothing to bring in', () => {
    const worktrees = [{ path: '/wt', hash: 'h', branch: 'main', detached: false, locked: false, prunable: false, isMain: false }];
    setBranches([branch('main', { behind: 1, upstream: 'origin/main' })], worktrees);
    checkoutRefBadge({ type: 'remote-branch', name: 'main', remote: 'origin' });
    expect(modalStore.fastForward).toMatchObject({ show: true, localBranch: 'main', remote: 'origin/main' });
    modalStore.closeFastForward();
    setBranches([branch('main', { upstream: 'origin/main' })], worktrees);
    checkoutRefBadge({ type: 'remote-branch', name: 'main', remote: 'origin' });
    expect(modalStore.fastForward.show).toBe(false);
    expect(modalStore.worktreeBlocked.show).toBe(true);
  });

  it('checks a local branch badge out without the behind check', async () => {
    setBranches([branch('feature', { behind: 2, upstream: 'origin/feature' })]);
    dirty.request.mockResolvedValue(false);
    expect(checkoutRefBadge({ type: 'branch', name: 'feature' })).toBe(true);
    await flush();
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'feature', pullAfter: false } }]);
  });

  it('checks a tag badge out by its full ref', async () => {
    dirty.request.mockResolvedValue(false);
    expect(checkoutRefBadge({ type: 'tag', name: 'v1' })).toBe(true);
    await flush();
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'refs/tags/v1', pullAfter: false } }]);
  });

  it('checks nothing out for HEAD or a stash', async () => {
    expect(checkoutRefBadge({ type: 'head', name: 'main' })).toBe(false);
    expect(checkoutRefBadge({ type: 'stash', name: 'stash' })).toBe(false);
    await flush();
    expect(posted()).toEqual([]);
    expect(dirty.request).not.toHaveBeenCalled();
  });
});

describe('checkoutTag', () => {
  // `git checkout v1` picks a branch named v1 over the tag.
  it('names the tag by its full ref, so a same-named branch cannot win', async () => {
    dirty.request.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    checkoutTag('v1');
    await flush();
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'refs/tags/v1', pullAfter: false } }]);
    checkoutTag('v2');
    await flush();
    expect(modalStore.checkoutCommit).toEqual({ show: true, hash: 'refs/tags/v2', detached: true, preferred: '' });
  });
});

describe('checkoutDetached', () => {
  it('checks out the commit itself, or asks first on a dirty tree', async () => {
    dirty.request.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    checkoutDetached('abc');
    await flush();
    expect(posted()).toEqual([{ type: 'checkout', payload: { ref: 'abc', pullAfter: false } }]);
    checkoutDetached('def');
    await flush();
    expect(modalStore.checkoutCommit).toEqual({ show: true, hash: 'def', detached: true, preferred: '' });
  });
});
