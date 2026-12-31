import { describe, it, expect, beforeEach } from 'vitest';
import { openPullFlow } from '../pull-flow';
import { modalStore } from '../stores/modals.svelte';
import { branchStore } from '../stores/branches.svelte';

const ORIGIN = { name: 'origin', fetchUrl: '', pushUrl: '' };
const MAIN = { name: 'main', current: true, ahead: 0, behind: 1, hash: 'a1' };

const notices = () => globalThis.__postedMessages
  .map(m => m.data as { type: string; payload?: { message?: string } })
  .filter(m => m.type === 'showNotification');

beforeEach(() => {
  modalStore.closeAll();
  branchStore.remotes = [];
  branchStore.branches = [];
  globalThis.__postedMessages = [];
});

describe('openPullFlow', () => {
  it('opens Pull for a branch with an upstream', () => {
    branchStore.remotes = [ORIGIN];
    branchStore.branches = [{ ...MAIN, upstream: 'origin/main' }];
    openPullFlow();
    expect(modalStore.pull.show).toBe(true);
  });

  it('opens Pull for the branch of another worktree, and says why not for one without a branch or an upstream', () => {
    branchStore.remotes = [ORIGIN];
    branchStore.branches = [{ ...MAIN, upstream: 'origin/main' }, { ...MAIN, name: 'feat', current: false, upstream: 'origin/feat' }, { ...MAIN, name: 'local', current: false }];
    openPullFlow('feat');
    expect(modalStore.pull).toEqual({ show: true, worktreeBranch: 'feat' });
    openPullFlow('main'); // its own worktree, from the sidebar's list
    expect(modalStore.pull).toEqual({ show: true, worktreeBranch: '' });
    modalStore.closePull();
    openPullFlow('local');
    openPullFlow('');
    expect(modalStore.pull.show).toBe(false);
    expect(notices().map(n => n.payload!.message)).toEqual([
      'Branch "local" has no upstream to pull from. Set one first.',
      'Pull needs a checked-out branch, but HEAD is detached.',
    ]);
  });

  it('opens the no-remotes notice when there is no remote', () => {
    openPullFlow();
    expect(modalStore.pull.show).toBe(false);
    expect(modalStore.noRemotesError.show).toBe(true);
  });

  it('says why instead of opening on a branch without an upstream, or a detached HEAD', () => {
    branchStore.remotes = [ORIGIN];
    branchStore.branches = [MAIN];
    openPullFlow();
    branchStore.branches = [];
    openPullFlow();
    expect(modalStore.pull.show).toBe(false);
    expect(notices().map(n => n.payload!.message)).toEqual([
      'Branch "main" has no upstream to pull from. Set one first.',
      'Pull needs a checked-out branch, but HEAD is detached.',
    ]);
  });
});
