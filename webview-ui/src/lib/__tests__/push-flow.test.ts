import { describe, it, expect, beforeEach } from 'vitest';
import { openPushFlow } from '../push-flow';
import { modalStore } from '../stores/modals.svelte';
import { branchStore } from '../stores/branches.svelte';

const ORIGIN = { name: 'origin', fetchUrl: '', pushUrl: '' };
const MAIN = { name: 'main', current: true, ahead: 1, behind: 0, hash: 'a1' };

beforeEach(() => {
  modalStore.closeAll();
  branchStore.remotes = [];
  branchStore.branches = [];
  globalThis.__postedMessages = [];
});

describe('openPushFlow', () => {
  it('opens Push for the current branch, preselecting the first remote', () => {
    branchStore.remotes = [{ ...ORIGIN, name: 'upstream' }];
    branchStore.branches = [MAIN];
    openPushFlow();
    expect(modalStore.push.show).toBe(true);
    expect(modalStore.push.remote).toBe('upstream');
  });

  it('opens the no-remotes notice when there is no remote', () => {
    branchStore.branches = [MAIN];
    openPushFlow();
    expect(modalStore.push.show).toBe(false);
    expect(modalStore.noRemotesError.show).toBe(true);
  });

  it('opens Push for another branch, also on a detached HEAD', () => {
    branchStore.remotes = [ORIGIN];
    branchStore.branches = [{ ...MAIN, current: false }];
    openPushFlow('main');
    expect(modalStore.push).toMatchObject({ show: true, branch: 'main' });
    branchStore.branches = [MAIN];
    openPushFlow('main');
    expect(modalStore.push.branch).toBe('');
  });

  it('on a detached HEAD, says a branch is needed instead of pushing a placeholder', () => {
    branchStore.remotes = [ORIGIN];
    branchStore.branches = [{ ...MAIN, current: false }];
    openPushFlow();
    expect(modalStore.push.show).toBe(false);
    const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    expect(types).toEqual(['showNotification']);
  });
});
