import { describe, it, expect, beforeEach } from 'vitest';
import { openHostModal } from '../host-modal';
import { modalStore } from '../stores/modals.svelte';
import { branchStore } from '../stores/branches.svelte';

beforeEach(() => {
  modalStore.deleteBranch = { show: false, name: '' };
  modalStore.merge = { show: false, source: '', target: '' };
  modalStore.stashApply = { show: false, index: 0, message: '', drop: false };
  modalStore.deleteRemoteBranch = { show: false, remote: '', name: '' };
});

describe('openHostModal', () => {
  it('opens the named modal with its fields', () => {
    openHostModal({ modal: 'deleteBranch', branchName: 'feature' });
    expect(modalStore.deleteBranch).toEqual({ show: true, name: 'feature' });
    openHostModal({ modal: 'deleteRemoteBranch', remote: 'origin', name: 'old' });
    expect(modalStore.deleteRemoteBranch).toEqual({ show: true, remote: 'origin', name: 'old' });
  });

  it('opens stash pop as an apply that drops the stash', () => {
    openHostModal({ modal: 'stashPop', index: 2, message: 'wip' });
    expect(modalStore.stashApply).toEqual({ show: true, index: 2, message: 'wip', drop: true });
  });

  it('merges into the current branch, or HEAD when detached', () => {
    branchStore.setData({ head: { detached: true, hash: 'abc' }, branches: [], tags: [], remotes: [], stashes: [], worktrees: [] });
    openHostModal({ modal: 'mergeBranch', branchName: 'feature' });
    expect(modalStore.merge).toEqual({ show: true, source: 'feature', target: 'HEAD' });
  });
});
