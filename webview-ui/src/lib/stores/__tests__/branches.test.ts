import { describe, it, expect, beforeEach } from 'vitest';
import { branchStore } from '../branches.svelte';
import type { BranchInfo, BranchData } from '../../types';

function makeBranch(overrides: Partial<BranchInfo>): BranchInfo {
  return {
    name: 'main',
    current: false,
    remote: undefined,
    upstream: undefined,
    hash: 'abc123',
    ahead: 0,
    behind: 0,
    ...overrides,
  };
}

const emptyData: BranchData = { head: { detached: false, hash: '' }, branches: [], tags: [], remotes: [], stashes: [], worktrees: [] };

beforeEach(() => {
  branchStore.setData(emptyData);
});

describe('branchStore.setData', () => {
  it('replaces all fields from the payload', () => {
    branchStore.setData({
      head: { detached: false, hash: '' },
      branches: [makeBranch({ name: 'main', current: true })],
      tags: [{ name: 'v1.0', hash: 'abc', isAnnotated: false }],
      remotes: [{ name: 'origin', fetchUrl: 'git@x', pushUrl: 'git@x' }],
      stashes: [{ index: 0, message: 'wip', date: '', hash: 's0' }],
      worktrees: [],
    });
    expect(branchStore.branches).toHaveLength(1);
    expect(branchStore.tags).toHaveLength(1);
    expect(branchStore.remotes).toHaveLength(1);
    expect(branchStore.stashes).toHaveLength(1);
  });

  it('setData stores head', () => {
    branchStore.setData({ ...emptyData, head: { detached: true, hash: 'abc' } });
    expect(branchStore.head).toEqual({ detached: true, hash: 'abc' });
  });

  it('setData replaces the previous head', () => {
    branchStore.setData({ ...emptyData, head: { detached: true, hash: 'abc' } });
    branchStore.setData(emptyData);
    expect(branchStore.head).toEqual({ detached: false, hash: '' });
  });
});

describe('branchStore.defaultRemote', () => {
  it('is origin, else the first remote, else none', () => {
    const setRemotes = (...names: string[]) =>
      branchStore.setData({ ...emptyData, remotes: names.map(name => ({ name, fetchUrl: '', pushUrl: '' })) });
    setRemotes('company', 'origin');
    expect(branchStore.defaultRemote).toBe('origin');
    setRemotes('company', 'fork');
    expect(branchStore.defaultRemote).toBe('company');
    setRemotes();
    expect(branchStore.defaultRemote).toBeNull();
  });
});

describe('branchStore.currentRemote', () => {
  const remotes = ['company', 'origin'].map(name => ({ name, fetchUrl: '', pushUrl: '' }));

  it('is the remote the current branch tracks, else the default one', () => {
    branchStore.setData({ ...emptyData, remotes, branches: [makeBranch({ current: true, upstream: 'company/main' })] });
    expect(branchStore.currentRemote).toBe('company');
    branchStore.setData({ ...emptyData, remotes, branches: [makeBranch({ current: true })] });
    expect(branchStore.currentRemote).toBe('origin');
    // A branch tracking a local one, `main`, or a remote that is gone.
    for (const upstream of ['main', 'gone/main']) {
      branchStore.setData({ ...emptyData, remotes, branches: [makeBranch({ current: true, upstream })] });
      expect(branchStore.currentRemote, upstream).toBe('origin');
    }
  });

  it('takes the remote checkout.defaultRemote names before origin', () => {
    branchStore.setData({ ...emptyData, remotes, preferredRemote: 'company' });
    expect(branchStore.defaultRemote).toBe('company');
    expect(branchStore.currentRemote).toBe('company');
    branchStore.setData({ ...emptyData, remotes });
    expect(branchStore.defaultRemote).toBe('origin');
  });
});

describe('branchStore derived getters', () => {
  beforeEach(() => {
    branchStore.setData({
      ...emptyData,
      branches: [
        makeBranch({ name: 'main', current: true }),
        makeBranch({ name: 'feature/login' }),
        makeBranch({ name: 'main', remote: 'origin' }),
        makeBranch({ name: 'develop', remote: 'upstream' }),
      ],
    });
  });

  it('localBranches excludes remote-tracking refs', () => {
    expect(branchStore.localBranches.map(b => b.name)).toEqual(['main', 'feature/login']);
  });

  it('remoteBranches includes only refs with a remote', () => {
    expect(branchStore.remoteBranches.map(b => b.remote)).toEqual(['origin', 'upstream']);
  });

  it('currentBranch returns the one with current=true', () => {
    expect(branchStore.currentBranch?.name).toBe('main');
    expect(branchStore.currentBranch?.current).toBe(true);
  });

  it('currentBranch is undefined when HEAD is detached', () => {
    branchStore.setData({
      ...emptyData,
      branches: [makeBranch({ name: 'main', current: false })],
    });
    expect(branchStore.currentBranch).toBeUndefined();
  });
});
