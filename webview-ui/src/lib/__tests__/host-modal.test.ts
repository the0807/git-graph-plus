import { describe, it, expect, vi } from 'vitest';
import { replyToLatest, settle } from '../../__tests__/host-reply';
import type { ShowModalPayload } from '../../../../src/utils/message-bus';
import { openHostModal } from '../host-modal';
import { modalStore } from '../stores/modals.svelte';
import { branchStore } from '../stores/branches.svelte';

describe('openHostModal', () => {
  it('opens the named modal with its fields', () => {
    branchStore.setData({
      head: { detached: false, hash: 'abc' }, tags: [], stashes: [], worktrees: [],
      branches: [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'abc', upstream: 'origin/main' }],
      remotes: [{ name: 'origin', fetchUrl: '', pushUrl: '' }],
    });
    const cases: Array<[ShowModalPayload, () => unknown, object]> = [
      [{ modal: 'deleteBranch', branchName: 'feature' }, () => modalStore.deleteBranch, { name: 'feature' }],
      [{ modal: 'deleteRemoteBranch', remote: 'origin', name: 'old' }, () => modalStore.deleteRemoteBranch, { remote: 'origin', name: 'old' }],
      [{ modal: 'renameBranch', branchName: 'old' }, () => modalStore.renameBranch, { oldName: 'old' }],
      [{ modal: 'createBranch' }, () => modalStore.createBranch, { startPoint: 'HEAD' }],
      [{ modal: 'mergeBranch', ref: 'refs/heads/feat' }, () => modalStore.merge, { source: 'refs/heads/feat', target: 'main' }],
      [{ modal: 'rebaseBranch', ref: 'refs/heads/feat' }, () => modalStore.rebase, { onto: 'refs/heads/feat' }],
      [{ modal: 'setUpstream', branchName: 'dev', upstream: 'origin/dev' }, () => modalStore.setUpstream, { branchName: 'dev', currentUpstream: 'origin/dev' }],
      [{ modal: 'createTag' }, () => modalStore.createTag, { ref: 'HEAD' }],
      [{ modal: 'deleteTag', tagName: 'v1' }, () => modalStore.deleteTag, { name: 'v1' }],
      [{ modal: 'deleteRemoteTag', tagName: 'v9' }, () => modalStore.deleteRemoteTag, { tagName: 'v9' }],
      [{ modal: 'stashSave' }, () => modalStore.stashSave, {}],
      [{ modal: 'stashPop', hash: 'h', index: 2, message: 'wip' }, () => modalStore.stashApply, { hash: 'h', index: 2, message: 'wip', drop: true }],
      [{ modal: 'stashDrop', hash: 'h', index: 1, message: 'wip' }, () => modalStore.stashDrop, { hash: 'h', index: 1, message: 'wip' }],
      [{ modal: 'stashBranch', hash: 'h', index: 1, message: 'wip' }, () => modalStore.stashBranch, { hash: 'h', index: 1, message: 'wip' }],
      [{ modal: 'addWorktree', defaultPath: '/wt/new' }, () => modalStore.addWorktree, { defaultPath: '/wt/new' }],
      [{ modal: 'removeWorktree', path: '/wt', branch: 'feat' }, () => modalStore.removeWorktree, { path: '/wt', branch: 'feat' }],
      [{ modal: 'manageRemotes' }, () => modalStore.manageRemotes, {}],
      [{ modal: 'push' }, () => modalStore.push, { remote: 'origin' }],
    ];
    for (const [payload, read, fields] of cases) {
      openHostModal(payload);
      expect(read(), payload.modal).toMatchObject({ show: true, ...fields });
      modalStore.closeAll();
    }
  });

  it('checks a remote branch out as the graph does: asks about local changes on a dirty tree', async () => {
    globalThis.__postedMessages = [];
    openHostModal({ modal: 'checkoutRemote', remoteName: 'origin/feat', localName: 'feat' });
    const ask = globalThis.__postedMessages.map(m => m.data as { type: string; payload: { requestId: string } }).find(m => m.type === 'checkDirty')!;
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'dirtyState', payload: { dirty: true, requestId: ask.payload.requestId } } }));
    await vi.waitFor(() => expect(modalStore.checkoutRemote).toMatchObject({ show: true, remoteName: 'origin/feat', localName: 'feat', dirty: true }));
    modalStore.closeAll();
  });

  it('labels the merge target as the graph menus do: the branch, or "current branch" when detached', () => {
    branchStore.setData({ head: { detached: true, hash: 'abc' }, branches: [], tags: [], remotes: [], stashes: [], worktrees: [] });
    openHostModal({ modal: 'mergeBranch', ref: 'refs/heads/feature' });
    expect(modalStore.merge).toEqual({ show: true, source: 'refs/heads/feature', target: branchStore.currentBranchLabel });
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

  it('opens push tag on the remote git pushes the current branch to', () => {
    const remotes = ['origin', 'fork'].map(name => ({ name, fetchUrl: '', pushUrl: '' }));
    branchStore.setData({ head: { detached: false, hash: 'abc' }, branches: [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'abc', pushRemote: 'fork' }], tags: [], remotes, stashes: [], worktrees: [] });
    openHostModal({ modal: 'pushTag', tagName: 'v1' });
    expect(modalStore.pushTag.remote).toBe('fork');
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

  it('fetches the only remote, whatever its name, without a modal', async () => {
    remotes('upstream');
    globalThis.__postedMessages = [];
    openHostModal({ modal: 'fetch' });
    expect(modalStore.fetch.show).toBe(false);
    replyToLatest('getTagClashes', 'tagClashes', { clashes: [] });
    await settle();
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'fetch', payload: expect.objectContaining({ remote: 'upstream', prune: true }) });
  });

  it('opens fetch on the default remote when there are several', () => {
    remotes('fork', 'upstream');
    openHostModal({ modal: 'fetch' });
    expect(modalStore.fetch).toEqual({ show: true, remote: branchStore.currentRemote });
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
