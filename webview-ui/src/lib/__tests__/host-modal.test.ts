import { describe, it, expect } from 'vitest';
import { openHostModal } from '../host-modal';
import { modalStore } from '../stores/modals.svelte';
import { branchStore } from '../stores/branches.svelte';

describe('openHostModal', () => {
  it('opens the named modal with its fields', () => {
    openHostModal({ modal: 'deleteBranch', branchName: 'feature' });
    expect(modalStore.deleteBranch).toEqual({ show: true, name: 'feature' });
    openHostModal({ modal: 'deleteRemoteBranch', remote: 'origin', name: 'old' });
    expect(modalStore.deleteRemoteBranch).toEqual({ show: true, remote: 'origin', name: 'old' });
  });

  it('opens set upstream with the branch\'s current upstream', () => {
    branchStore.setData({ head: { detached: false, hash: 'abc' }, branches: [], tags: [], remotes: [{ name: 'origin', fetchUrl: '', pushUrl: '' }], stashes: [], worktrees: [] });
    openHostModal({ modal: 'setUpstream', branchName: 'dev', upstream: 'origin/dev' });
    expect(modalStore.setUpstream).toEqual({ show: true, branchName: 'dev', currentUpstream: 'origin/dev' });
  });

  it('opens stash pop as an apply that drops the stash', () => {
    openHostModal({ modal: 'stashPop', index: 2, message: 'wip' });
    expect(modalStore.stashApply).toEqual({ show: true, index: 2, message: 'wip', drop: true });
  });

  it('labels the merge target as the graph menus do: the branch, or "current branch" when detached', () => {
    branchStore.setData({ head: { detached: true, hash: 'abc' }, branches: [], tags: [], remotes: [], stashes: [], worktrees: [] });
    openHostModal({ modal: 'mergeBranch', branchName: 'feature' });
    expect(modalStore.merge).toEqual({ show: true, source: 'feature', target: branchStore.currentBranchLabel });
    expect(branchStore.currentBranchLabel).not.toBe('HEAD');
  });
});

describe('openHostModal for a sidebar tag', () => {
  it('opens the no-remotes notice instead of pushing a tag to a made-up remote', () => {
    branchStore.setData({ head: { detached: false, hash: 'abc' }, branches: [], tags: [], remotes: [], stashes: [], worktrees: [] });
    openHostModal({ modal: 'pushTag', tagName: 'v1' });
    expect(modalStore.pushTag.show).toBe(false);
    expect(modalStore.noRemotesError.show).toBe(true);
  });

  it('opens push tag on the first remote', () => {
    branchStore.setData({ head: { detached: false, hash: 'abc' }, branches: [], tags: [], remotes: [{ name: 'upstream', fetchUrl: '', pushUrl: '' }], stashes: [], worktrees: [] });
    openHostModal({ modal: 'pushTag', tagName: 'v1' });
    expect(modalStore.pushTag).toMatchObject({ show: true, tagName: 'v1', remote: 'upstream' });
  });

  it('opens push all tags as the push tag modal without a tag', () => {
    branchStore.setData({ head: { detached: false, hash: 'abc' }, branches: [], tags: [], remotes: [{ name: 'upstream', fetchUrl: '', pushUrl: '' }], stashes: [], worktrees: [] });
    openHostModal({ modal: 'pushAllTags' });
    expect(modalStore.pushTag).toMatchObject({ show: true, tagName: null, remote: 'upstream' });
  });

  it('asks the extension for the tag details, which open the modal', () => {
    globalThis.__postedMessages = [];
    openHostModal({ modal: 'tagDetails', tagName: 'v1' });
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'showTagDetails', payload: { name: 'v1' } });
  });
});

describe('openHostModal for a sidebar fetch or set upstream', () => {
  const remotes = (...names: string[]) => branchStore.setData({
    head: { detached: false, hash: 'abc' }, branches: [], tags: [],
    remotes: names.map(name => ({ name, fetchUrl: '', pushUrl: '' })), stashes: [], worktrees: [],
  });

  it('fetches the only remote, whatever its name, without a modal', () => {
    remotes('upstream');
    globalThis.__postedMessages = [];
    openHostModal({ modal: 'fetch' });
    expect(modalStore.fetch.show).toBe(false);
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'fetch', payload: { remote: 'upstream', prune: true } });
  });

  it('opens fetch on the default remote when there are several', () => {
    remotes('fork', 'upstream');
    openHostModal({ modal: 'fetch' });
    expect(modalStore.fetch).toEqual({ show: true, remote: branchStore.defaultRemote });
  });

  it('opens the no-remotes notice for a fetch or set upstream without a remote', () => {
    remotes();
    openHostModal({ modal: 'fetch' });
    expect(modalStore.fetch.show).toBe(false);
    openHostModal({ modal: 'setUpstream', branchName: 'dev' });
    expect(modalStore.setUpstream.show).toBe(false);
    expect(modalStore.noRemotesError.show).toBe(true);
  });
});

describe('openHostModal for a sidebar pull or push', () => {
  const state = (upstream?: string) => branchStore.setData({
    head: { detached: false, hash: 'abc' }, tags: [], stashes: [], worktrees: [],
    branches: [{ name: 'main', current: true, ahead: 1, behind: 1, hash: 'abc', ...(upstream ? { upstream } : {}) }],
    remotes: [{ name: 'origin', fetchUrl: '', pushUrl: '' }],
  });

  it('opens pull for a branch with an upstream, as the toolbar does', () => {
    state('origin/main');
    openHostModal({ modal: 'pull' });
    expect(modalStore.pull.show).toBe(true);
  });

  it('says why instead of opening pull for a branch without an upstream', () => {
    state();
    globalThis.__postedMessages = [];
    openHostModal({ modal: 'pull' });
    expect(modalStore.pull.show).toBe(false);
    expect(globalThis.__postedMessages.map(m => (m.data as { type: string }).type)).toEqual(['showNotification']);
  });

  it('opens the no-remotes notice for a pull or push without a remote', () => {
    branchStore.setData({ head: { detached: false, hash: 'abc' }, branches: [], tags: [], remotes: [], stashes: [], worktrees: [] });
    openHostModal({ modal: 'pull' });
    openHostModal({ modal: 'push' });
    expect(modalStore.pull.show).toBe(false);
    expect(modalStore.push.show).toBe(false);
    expect(modalStore.noRemotesError.show).toBe(true);
  });
});
