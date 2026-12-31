import { describe, it, expect, beforeEach } from 'vitest';

import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import { modalStore, type ModalKey } from '../modals.svelte';

const posted = () => globalThis.__postedMessages.map(m => m.data);

// modalStore is a singleton, so each test must close everything before it
// touches state — otherwise leakage between tests masks bugs.
beforeEach(() => {
  modalStore.closeAll();
});

describe('modalStore.open/close', () => {
  it('openDeleteBranch sets show and name', () => {
    modalStore.openDeleteBranch('feature/login');
    expect(modalStore.deleteBranch).toEqual({ show: true, name: 'feature/login' });
  });

  it('closeDeleteBranch clears the name too (no stale leak)', () => {
    modalStore.openDeleteBranch('feature/login');
    modalStore.closeDeleteBranch();
    expect(modalStore.deleteBranch).toEqual({ show: false, name: '' });
  });

  it('openCreateBranch takes the start point', () => {
    modalStore.openCreateBranch('main');
    expect(modalStore.createBranch.startPoint).toBe('main');
  });

  it('openMerge captures both source and target', () => {
    modalStore.openMerge('feature/x', 'main');
    expect(modalStore.merge).toEqual({ show: true, source: 'feature/x', target: 'main' });
  });

  it('openPush takes the remote and defaults to the whole branch', () => {
    modalStore.openPush('upstream');
    expect(modalStore.push).toEqual({ show: true, remote: 'upstream', commit: null, branch: '' });
  });

  it('openPull is for the current branch unless it names one of a worktree', () => {
    modalStore.openPull('feat');
    modalStore.openPull();
    expect(modalStore.pull).toEqual({ show: true, worktreeBranch: '' });
  });
});

describe('modalStore.anyOpen', () => {
  // Every one has to count: a modal kept outside the store, or left out of
  // anyOpen (amend once was), let ↑/↓ and Esc act on the graph behind it.
  it('counts each modal as open until it is closed, by its own close or by closeAll', () => {
    // A new modal without a row here doesn't compile.
    const opens: Record<ModalKey, () => void> = {
      stashDrop: () => modalStore.openStashDrop({ hash: 'h', index: 1, message: 'wip' }),
      stashBranch: () => modalStore.openStashBranch({ hash: 'h', index: 1, message: 'wip' }),
      stashApply: () => modalStore.openStashApply({ hash: 'h', index: 0, message: 'm' }, false),
      stashSave: () => modalStore.openStashSave(),
      stashRestore: () => modalStore.openStashRestore({ hash: 'h', index: 0, message: 'm' }, ['a']),
      deleteBranch: () => modalStore.openDeleteBranch('b'),
      cleanUpBranches: () => modalStore.openCleanUpBranches(),
      undo: () => modalStore.openUndo(),
      deleteTag: () => modalStore.openDeleteTag('t'),
      deleteRemoteTag: () => modalStore.openDeleteRemoteTag('v1'),
      deleteRemoteBranch: () => modalStore.openDeleteRemoteBranch('origin', 'x'),
      createBranch: () => modalStore.openCreateBranch('main'),
      createTag: () => modalStore.openCreateTag('main'),
      renameBranch: () => modalStore.openRenameBranch('x'),
      checkoutRemote: () => modalStore.openCheckoutRemote('origin/x', 'x'),
      checkoutCommit: () => modalStore.openCheckoutCommit('abc'),
      addWorktree: () => modalStore.openAddWorktree('/tmp/wt', 'main'),
      removeWorktree: () => modalStore.openRemoveWorktree('/p', 'x'),
      worktreeBlocked: () => modalStore.openWorktreeBlocked([{ ref: 'main', path: '/wt', displayPath: '~/wt', isMain: false }]),
      tagDetails: () => modalStore.openTagDetails('v1', 'note'),
      merge: () => modalStore.openMerge('a', 'b'),
      rebase: () => modalStore.openRebase('abc'),
      interactiveRebase: () => modalStore.openInteractiveRebase(null),
      rebaseTarget: () => modalStore.openRebaseTarget(['main'], 'abc'),
      reset: () => modalStore.openReset('abc'),
      cherryPick: () => modalStore.openCherryPick(['abc']),
      revert: () => modalStore.openRevert('abc'),
      amend: () => modalStore.openAmend({ hash: 'h', message: 'm', isPushed: false }),
      autosquash: () => modalStore.openAutosquash({ hash: 'abc', subject: 's', message: 'm', mode: 'fixup' }),
      squash: () => modalStore.openSquash([], false),
      fastForward: () => modalStore.openFastForward('main', 'origin/main'),
      abortConfirm: () => modalStore.openAbortConfirm('merge'),
      addRemote: () => modalStore.openAddRemote(),
      manageRemotes: () => modalStore.openManageRemotes(),
      noRemotesError: () => modalStore.openNoRemotesError(),
      setUpstream: () => modalStore.openSetUpstream('x'),
      userDetails: () => modalStore.openUserDetails(),
      rerunPipeline: () => modalStore.openRerunPipeline({ remote: 'origin', forge: 'github', run: run(1), scopes: ['all'], failed: 0, total: 1 }),
      cancelPipeline: () => modalStore.openCancelPipeline('origin', run(1)),
      changeJob: () => modalStore.openChangeJob({ remote: 'origin', forge: 'github', run: run(1), job: { id: '5', name: 'test' }, action: 'rerun' }),
      fetch: () => modalStore.openFetch('origin'),
      pull: () => modalStore.openPull(),
      push: () => modalStore.openPush('origin'),
      pushTag: () => modalStore.openPushTag('v1', 'origin'),
      flowInit: () => modalStore.openFlowInit(),
      flowStart: () => modalStore.openFlowStart('feature'),
      flowFinish: () => modalStore.openFlowFinish('feature', 'feature/x'),
    };
    const modals = Object.entries(opens) as Array<[ModalKey, () => void]>;
    expect(modalStore.anyOpen).toBe(false);
    for (const [key, open] of modals) {
      open();
      expect(modalStore.anyOpen, key).toBe(true);
      modalStore[`close${key[0].toUpperCase()}${key.slice(1)}` as `close${Capitalize<ModalKey>}`]();
      expect(modalStore.anyOpen, key).toBe(false);
    }
    for (const [, open] of modals) open();
    modalStore.closeAll();
    expect(modals.filter(([key]) => modalStore[key].show)).toEqual([]);
    expect(modalStore.anyOpen).toBe(false);
  });

  it('maps each commit-menu modal to its own field', () => {
    modalStore.openCommitMenuModal({ kind: 'autosquash', hash: 'h', subject: 's', message: 'amend! s', mode: 'amend' });
    expect(modalStore.autosquash).toEqual({ show: true, hash: 'h', subject: 's', message: 'amend! s', mode: 'amend' });
    modalStore.openCommitMenuModal({ kind: 'cherryPick', commits: ['a', 'b'] });
    expect(modalStore.cherryPick).toEqual({ show: true, commits: ['a', 'b'] });
  });

  it('holds the selection-rebase base after its target modal closes', () => {
    modalStore.openRebaseTarget(['feature'], 'base1');
    modalStore.closeRebaseTarget();
    expect(modalStore.rebaseAfterCheckout).toBe('base1');
  });
});

describe('modalStore — remaining open methods', () => {
  it('openSetUpstream captures branch and currentUpstream (defaults blank)', () => {
    modalStore.openSetUpstream('feat');
    expect(modalStore.setUpstream).toEqual({ show: true, branchName: 'feat', currentUpstream: '' });
    modalStore.closeSetUpstream();
    modalStore.openSetUpstream('feat', 'origin/feat');
    expect(modalStore.setUpstream.currentUpstream).toBe('origin/feat');
  });

  it('openFlowStart captures the flow type', () => {
    modalStore.openFlowStart('release');
    expect(modalStore.flowStart).toEqual({ show: true, flowType: 'release' });
  });

  it('openPushTag takes the remote', () => {
    modalStore.openPushTag('v1.0', 'fork');
    expect(modalStore.pushTag).toEqual({ show: true, tagName: 'v1.0', remote: 'fork' });
  });
});

describe('modalStore.openStashRestore', () => {
  it('captures index, message and paths', () => {
    modalStore.openStashRestore({ hash: 'h', index: 2, message: 'wip' }, ['a.ts', 'b.ts']);
    expect(modalStore.stashRestore).toEqual({ show: true, hash: 'h', index: 2, message: 'wip', paths: ['a.ts', 'b.ts'] });
    modalStore.closeStashRestore();
    expect(modalStore.stashRestore.show).toBe(false);
  });
});

describe('modalStore.closeForSource', () => {
  it('is a no-op when the source is undefined', () => {
    modalStore.openUserDetails();
    modalStore.closeForSource(undefined);
    expect(modalStore.userDetails.show).toBe(true);
  });

  it('closes the user details modal, which stays open while it saves', () => {
    modalStore.openUserDetails();
    modalStore.closeForSource('setUserDetails');
    expect(modalStore.userDetails.show).toBe(false);
    modalStore.openUserDetails();
    modalStore.closeForSource('removeUserDetails');
    expect(modalStore.userDetails.show).toBe(false);
  });

  it('leaves the same modal opened again while the failed request ran', () => {
    // The first Fetch modal closed when it posted; this one is a new one.
    modalStore.openFetch('origin');
    modalStore.closeForSource('fetch');
    expect(modalStore.fetch.show).toBe(true);
    modalStore.openCheckoutRemote('origin/feature', 'feature');
    modalStore.closeForSource('checkout');
    expect(modalStore.checkoutRemote.show).toBe(true);
  });

  it('leaves an unrelated modal alone', () => {
    modalStore.openCreateBranch('main');
    modalStore.closeForSource('merge');
    expect(modalStore.createBranch.show).toBe(true);
  });
});

describe('modalStore.runDrag', () => {
  beforeEach(() => {
    modalStore.closeDragAction();
  });

  it('posts a dragRebase message immediately when tree is clean', () => {
    modalStore.runDrag({ op: 'rebase', source: 'feat', target: 'main' }, false);
    expect(posted()).toContainEqual(
      expect.objectContaining({ type: 'dragRebase', payload: expect.objectContaining({ source: 'feat', target: 'main' }) }),
    );
    expect(modalStore.dragAction).toBeNull();
  });

  it('posts a dragMerge message immediately when tree is clean', () => {
    modalStore.runDrag({ op: 'merge', source: 'feat', target: 'main', mode: 'squash' }, false);
    expect(posted()).toContainEqual(
      expect.objectContaining({ type: 'dragMerge', payload: { source: 'feat', target: 'main', mode: 'squash' } }),
    );
  });

  it('defers to dragAction (DirtyActionModal) when tree is dirty', () => {
    modalStore.runDrag({ op: 'rebase', source: 'feat', target: 'main' }, true);
    expect(posted()).toEqual([]);
    expect(modalStore.dragAction).toEqual({ op: 'rebase', source: 'feat', target: 'main' });
    expect(modalStore.anyOpen).toBe(true);
  });
});
