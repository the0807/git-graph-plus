import { describe, it, expect, beforeEach } from 'vitest';
import { answerDirty, replyToLatest, postFromHost } from './host-reply';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import App from '../App.svelte';
import { commitStore } from '../lib/stores/commits.svelte';
import { branchStore } from '../lib/stores/branches.svelte';
import { uiStore } from '../lib/stores/ui.svelte';
import { modalStore } from '../lib/stores/modals.svelte';
import { waitUntil } from './wait-until';
import type { ShowModalPayload } from '../../../src/utils/message-bus';
import { makeCommit } from './commit-fixture';
import { tagClash } from './tag-clash-fixture';
import { CLASSIC_FLOW } from './flow-config';

// setup.ts resets every store to its defaults; App's tests start with
// auto-loading off so a render doesn't ask for more history by itself.
beforeEach(() => {
  // On by default; App tests that scroll would otherwise load more.
  uiStore.autoLoadHistory = false;
});

describe('App — operationComplete branches', () => {
  it('bisectReset clears the bisect banner', async () => {
    const { container } = render(App);
    postFromHost('bisectState', { state: { phase: 'found', culprit: 'abcdef1', subject: 'x' } });
    await waitFor(() => {
      expect(container.querySelector('.search-bar:not([inert])')).toBeNull();
    });
    postFromHost('operationComplete', { operation: 'bisectReset' });
    await waitFor(() => {
      // SearchBar re-appears once the bisect is gone
      expect(container.querySelector('.search-bar:not([inert])')).not.toBeNull();
    });
  });

  it('copied operation posts a showNotification message', async () => {
    render(App);
    globalThis.__postedMessages = [];
    postFromHost('operationComplete', { operation: 'copied' });
    await waitFor(() => {
      expect(globalThis.__postedMessages.some(
        (m) => (m.data as { type?: string }).type === 'showNotification'
      )).toBe(true);
    });
  });
});

describe('App — modal callback payloads', () => {
  it('delete branch modal calls deleteBranch with the right payload', async () => {
    render(App);
    modalStore.openDeleteBranch('feat/x');
    await waitFor(() => {
      expect(document.querySelector('.modal button.danger-btn')).not.toBeNull();
    });
    globalThis.__postedMessages = [];
    // The DeleteBranchModal's delete button (inside .modal, not the conflict banner)
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.danger-btn')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'deleteBranch'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { name: string } }).payload.name).toBe('feat/x');
    expect(modalStore.deleteBranch.show).toBe(false);
  });

  it('pull modal posts pull and flips operating=pull', async () => {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h', upstream: 'origin/main' },
    ];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    render(App);
    modalStore.openPull();
    await waitFor(() => expect(document.querySelector('button.primary')).not.toBeNull());
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('button.primary')!);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'pull'
    )).toBe(true);
    expect(uiStore.operating).toBe('pull');
    expect(modalStore.pull.show).toBe(false);
  });

  it('pull modal of another worktree posts its branch, and closes once the worktree left that', async () => {
    const other = { name: 'feat', current: false, ahead: 0, behind: 1, hash: 'h', upstream: 'origin/feat' };
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }, other];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    branchStore.worktrees = [{ path: '/wt', hash: 'h', branch: 'feat', detached: false, locked: false, prunable: false, isMain: false }];
    render(App);
    modalStore.openPull('feat');
    await waitFor(() => expect(document.querySelector('.folder-path')?.textContent).toBe('/wt'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('button.primary')!);
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'pull', payload: { worktreeBranch: 'feat' } });
    expect(uiStore.operating).toBe('pull');
    modalStore.openPull('feat');
    branchStore.worktrees = [];
    await waitFor(() => expect(modalStore.pull.show).toBe(false));
  });

  it('squash modal posts the interactive rebase with its base and squash count', async () => {
    const mk = (hash: string, subject: string, parents: string[]) => makeCommit(hash, { subject, parents });
    const chain = [mk('a', 'first', ['r']), mk('b', 'second', ['a'])];
    render(App);
    modalStore.openSquash(chain, false);
    await waitFor(() => expect(document.querySelector('.modal textarea')).not.toBeNull());
    replyToLatest('getRebaseCommits', 'rebaseCommitsData', { commits: chain });
    await waitFor(() => expect(document.querySelector<HTMLButtonElement>('.modal button.primary')!.disabled).toBe(false));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    await answerDirty(true);
    const rebase = globalThis.__postedMessages.map(m => m.data as { type?: string; payload?: { base: string; squashCount: number } })
      .find(m => m.type === 'interactiveRebase');
    expect(rebase?.payload).toMatchObject({ base: 'r', squashCount: 2, autostash: true });
    expect(modalStore.squash.show).toBe(false);
  });

  it('fetch modal posts fetch and flips operating=fetch', async () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    render(App);
    modalStore.openFetch('origin');
    await waitFor(() => expect(document.querySelector('button.primary')).not.toBeNull());
    await fireEvent.click(document.querySelector<HTMLButtonElement>('button.primary')!);
    // Pressed before the modal had checked the tags: they are shown first.
    replyToLatest('getTagClashes', 'tagClashes', { clashes: [tagClash('v1', 'origin')] });
    await waitFor(() => expect(document.querySelectorAll('.modal input[type="checkbox"]')).toHaveLength(2));
    await fireEvent.click(document.querySelectorAll('.modal input[type="checkbox"]')[1]);
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal .danger-btn')!);
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({
      type: 'fetch',
      payload: { remote: 'origin', prune: true, tagsChecked: true, replaceTags: [{ name: 'v1', from: 'v1-l', to: 'v1-origin' }] },
    });
    expect(modalStore.fetch.show).toBe(false);
    expect(uiStore.operating).toBe('fetch');
  });
});

describe('App — modal action callbacks (exhaustive)', () => {
  // Each test below renders App, opens a single modal via modalStore, clicks
  // the primary/danger action, and verifies the resulting postMessage payload.
  // This exercises the inline `onDelete`/`onCreate`/etc. callbacks in App.svelte.

  function commonBranchState() {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h', upstream: 'origin/main' },
    ];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
  }

  // Confirming with the defaults posts this and closes the modal. `host` opens
  // it as a sidebar command does, which also covers the showModal wiring.
  const host = (payload: ShowModalPayload) => postFromHost('showModal', payload);
  it.each<[string, () => void, object]>([
    ['deleteTag', () => modalStore.openDeleteTag('v1.0'), { name: 'v1.0' }],
    ['stashApply', () => modalStore.openStashApply({ hash: 'h2', index: 2, message: 'wip' }, false), { hash: 'h2', drop: false }],
    ['merge', () => modalStore.openMerge('refs/heads/feat', 'main'), { branch: 'refs/heads/feat' }],
    ['stashSave', () => modalStore.openStashSave(), {}],
    ['createBranch', () => modalStore.openCheckoutRemote('origin/feat', 'feat'), { startPoint: 'refs/remotes/origin/feat', checkout: true }],
    ['setUpstream', () => modalStore.openSetUpstream('main', 'origin/main'), {}],
    ['pushTag', () => modalStore.openPushTag('v1.0', 'origin'), { name: 'v1.0', remote: 'origin' }],
    ['pushAllTags', () => modalStore.openPushTag(null, 'origin'), { remote: 'origin' }],
    ['flowInit', () => modalStore.openFlowInit(), {}],
    ['flowAction', () => modalStore.openFlowFinish('feature', 'feature/login'), { flowType: 'feature', action: 'finish', name: 'login' }],
    ['deleteRemoteTag', () => host({ modal: 'deleteRemoteTag', tagName: 'v9' }), { name: 'v9', remote: 'origin' }],
    ['deleteRemoteBranch', () => modalStore.openDeleteRemoteBranch('origin', 'feat'), {}],
    ['worktreeRemove', () => modalStore.openRemoveWorktree('/wt', 'feat'), { path: '/wt' }],
    ['stashDrop', () => host({ modal: 'stashDrop', hash: 'h1', index: 1, message: 'wip' }), { hash: 'h1' }],
  ])('confirming posts %s and closes the modal', async (type, open, payload) => {
    commonBranchState();
    render(App);
    postFromHost('flowStatus', {
      cli: 'next', initialized: true,
      config: CLASSIC_FLOW,
    });
    open();
    const confirm = await waitUntil(() => document.querySelector<HTMLButtonElement>('.modal button.primary, .modal .danger-btn'));
    globalThis.__postedMessages = [];
    await fireEvent.click(confirm);
    // Closing may also call off the conflict check the modal started.
    const posted = globalThis.__postedMessages.map(m => m.data as { type: string }).filter(m => m.type !== 'cancelConflictPrediction');
    expect(posted).toEqual([{ type, payload: expect.objectContaining(payload) }]);
    expect(modalStore.anyOpen).toBe(false);
  });

  it('starts a new branch or worktree at the branch, not at a tag of its name', async () => {
    commonBranchState();
    branchStore.worktrees = [{ path: '/repo', hash: 'h', branch: 'main', detached: false, locked: false, prunable: false, isMain: true }];
    render(App);
    const type = async (selector: string, value: string) => {
      await fireEvent.input(await waitUntil(() => document.querySelector<HTMLInputElement>(selector)), { target: { value } });
      await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    };
    const posted = (name: string) => globalThis.__postedMessages.map(m => m.data as { type: string; payload: object }).find(m => m.type === name)?.payload;
    modalStore.openCreateBranch('main');
    await type('#create-branch-name', 'topic');
    expect(posted('createBranch')).toMatchObject({ name: 'topic', startPoint: 'refs/heads/main' });
    modalStore.openAddWorktree('/wt/', 'main');
    await type('#wt-branch', 'topic');
    expect(posted('worktreeAdd')).toMatchObject({ newBranch: 'topic', branch: 'refs/heads/main' });
  });

  it('offers to delete the merged branch only when it is a local one', async () => {
    commonBranchState();
    branchStore.branches = [...branchStore.branches, { name: 'feat', current: false, ahead: 0, behind: 0, hash: 'f' }];
    render(App);
    const offered = async (ref: string) => {
      modalStore.openMerge(ref, 'main');
      await waitUntil(() => document.querySelector('.modal'));
      const found = document.querySelector('.modal')!.textContent!.includes("'feat'");
      modalStore.closeMerge();
      await waitUntil(() => (document.querySelector('.modal') ? null : true));
      return found;
    };
    expect(await offered('refs/heads/feat')).toBe(true);
    expect(await offered('refs/tags/feat')).toBe(false);
  });

  it('DeleteBranchModal — onClose closes the modal without posting', async () => {
    render(App);
    modalStore.openDeleteBranch('feat');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    // First button inside the modal body is the Cancel button (header X is outside form-actions)
    const cancel = document.querySelector<HTMLButtonElement>('.modal .form-actions button')!;
    await fireEvent.click(cancel);
    expect(modalStore.deleteBranch.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'deleteBranch'
    )).toBe(false);
  });

  it('RenameBranchModal — onRename posts renameBranch', async () => {
    render(App);
    modalStore.openRenameBranch('old');
    await waitUntil(() => document.querySelector('.modal input.modal-input'));
    const input = document.querySelector<HTMLInputElement>('.modal input.modal-input')!;
    await fireEvent.input(input, { target: { value: 'new-name' } });
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'renameBranch'
    );
    expect((req!.data as { payload: { oldName: string; newName: string } }).payload).toEqual({
      oldName: 'old', newName: 'new-name',
    });
  });

  it('CreateBranchModal — onCreate posts createBranch', async () => {
    render(App);
    modalStore.openCreateBranch('HEAD');
    await waitUntil(() => document.querySelector('.modal input.modal-input'));
    const inputs = document.querySelectorAll<HTMLInputElement>('.modal input.modal-input');
    await fireEvent.input(inputs[0], { target: { value: 'new-feat' } });
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'createBranch'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { name: string } }).payload.name).toBe('new-feat');
  });

  it('CreateTagModal — onCreate posts one createTag carrying the push, so the host pushes after creating', async () => {
    commonBranchState();
    render(App);
    modalStore.openCreateTag('HEAD');
    await waitUntil(() => document.querySelector('.modal input.modal-input'));
    const input = document.querySelector<HTMLInputElement>('.modal input.modal-input')!;
    await fireEvent.input(input, { target: { value: 'v9' } });
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const sent = globalThis.__postedMessages.map(m => m.data as { type: string; payload?: { push?: object } });
    expect(sent.find(m => m.type === 'createTag')?.payload?.push).toEqual({ remote: 'origin' });
    expect(sent.some(m => m.type === 'pushTag')).toBe(false);
  });

  it('CheckoutCommitModal on a detached HEAD offers the branch, not "HEAD"', async () => {
    branchStore.branches = [{ name: 'feature', current: false, ahead: 0, behind: 0, hash: 'h1' }];
    commitStore.commits = [{
      hash: 'h1', abbreviatedHash: 'h1',
      author: { name: 'A', email: 'a@x.com', date: '' },
      committer: { name: 'A', email: 'a@x.com', date: '' },
      subject: 'fix', body: '', parents: [],
      refs: [{ type: 'head', name: 'HEAD' }, { type: 'branch', name: 'feature' }],
    }];
    render(App);
    modalStore.openCheckoutCommit('h1');
    await waitUntil(() => document.querySelector('.modal'));
    const req = (globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: { requestId?: string } }>)
      .findLast(p => p.type === 'checkDirty')!;
    postFromHost('dirtyState', { requestId: req.payload!.requestId, dirty: false });
    await waitUntil(() => document.querySelector('.modal button.primary:not([disabled])'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    // A clean tree carries no local-changes choice, so the branch checkout asks again.
    const again = await waitUntil(() => (globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: { requestId?: string } }>)
      .find(p => p.type === 'checkDirty'));
    postFromHost('dirtyState', { requestId: again.payload!.requestId, dirty: false });
    const checkout = await waitUntil(() => (globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: { ref?: string } }>)
      .find(p => p.type === 'checkout'));
    expect(checkout.payload?.ref).toBe('feature');
  });

  it('CheckoutCommitModal leaves out the branches of other worktrees', async () => {
    branchStore.branches = ['used', 'a', 'b'].map(name => ({ name, current: false, ahead: 0, behind: 0, hash: 'h1' }));
    branchStore.worktrees = [{ path: '/wt', hash: 'h1', branch: 'used', detached: false, locked: false, prunable: false, isMain: false }];
    commitStore.commits = [{ ...makeCommit('h1'), refs: ['used', 'a', 'b'].map(name => ({ type: 'branch' as const, name })) }];
    render(App);
    modalStore.openCheckoutCommit('h1');
    await fireEvent.click(await waitUntil(() => document.querySelector<HTMLElement>('.modal .color-select-btn')));
    expect([...document.querySelectorAll('[role="option"]')].map(o => o.textContent?.trim())).toEqual(['a', 'b']);
  });

  it('CheckoutCommitModal on a remote branch that several local ones track asks which, but not again about local changes', async () => {
    const tracking = (name: string, ahead: number, behind: number) => ({ name, current: false, upstream: 'origin/develop', ahead, behind, hash: 'h1' });
    branchStore.branches = [tracking('ahead', 1, 2), tracking('develop', 0, 0)];
    branchStore.worktrees = [];
    commitStore.commits = [{ ...makeCommit('h1'), refs: [{ type: 'remote-branch', remote: 'origin', name: 'develop' }] }];
    render(App);
    modalStore.openCheckoutCommit('h1');
    const posted = () => globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: { requestId?: string; ref?: string; localChanges?: string } }>;
    const asked = await waitUntil(() => posted().findLast(p => p.type === 'checkDirty'));
    postFromHost('dirtyState', { requestId: asked.payload!.requestId, dirty: true });
    await fireEvent.click(await waitUntil(() => document.querySelector<HTMLInputElement>('.modal input[value="stash"]')));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    await fireEvent.click(await waitUntil(() => document.querySelector<HTMLElement>('.modal .color-select-btn')));
    expect(document.querySelector('.modal-pill--target')!.textContent).toBe('develop');
    expect(document.querySelector('.modal input[type="radio"]')).toBeNull();
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map(o => o.textContent!.replace(/\s/g, ''))).toEqual(['ahead↑1↓2', 'develop']);
    await fireEvent.click(options[0]);
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    expect(posted().filter(p => p.type === 'checkDirty' || p.type === 'checkout')).toEqual([{ type: 'checkout', payload: { ref: 'ahead', pullAfter: false, localChanges: 'stash' } }]);
    expect(modalStore.anyOpen).toBe(false);
  });

  it('CheckoutCommitModal does what was picked for a branch behind its upstream, without a second modal', async () => {
    branchStore.worktrees = [];
    branchStore.branches = [{ name: 'develop', current: false, upstream: 'origin/develop', ahead: 0, behind: 2, hash: 'h1' }];
    commitStore.commits = [{ ...makeCommit('h1'), refs: [{ type: 'branch', name: 'develop' }] }];
    render(App);
    const actions = () => (globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: { requestId?: string } }>);
    const answerDirty = async (dirty: boolean) => {
      const asked = await waitUntil(() => actions().findLast(p => p.type === 'checkDirty'));
      postFromHost('dirtyState', { requestId: asked.payload!.requestId, dirty });
    };
    const run = async (choice: string) => {
      globalThis.__postedMessages = [];
      modalStore.openCheckoutCommit('h1');
      await answerDirty(false);
      await fireEvent.click(await waitUntil(() => document.querySelector(`.modal input[value="${choice}"]`)));
      await fireEvent.click(await waitUntil(() => document.querySelector<HTMLElement>('.modal button.primary:not([disabled])')));
      if (choice === 'checkout') { await waitUntil(() => actions().filter(p => p.type === 'checkDirty').length > 1); await answerDirty(false); }
      const done = await waitUntil(() => actions().find(p => p.type === 'fastForward' || p.type === 'checkout'));
      expect(modalStore.anyOpen).toBe(false);
      return done;
    };
    expect(await run('fast-forward')).toEqual({ type: 'fastForward', payload: { local: 'develop', remote: 'origin/develop', noCheckout: false } });
    expect(await run('in-place')).toEqual({ type: 'fastForward', payload: { local: 'develop', remote: 'origin/develop', noCheckout: true } });
    expect(await run('checkout')).toEqual({ type: 'checkout', payload: { ref: 'develop', pullAfter: false } });
  });

  it('FlowStartModal — onStart posts flowAction with action=start', async () => {
    render(App);
    // FlowStart requires flowConfig — seed via flowStatus message
    postFromHost('flowStatus', {
      cli: 'next', initialized: true,
      config: CLASSIC_FLOW,
    });
    modalStore.openFlowStart('feature');
    await waitUntil(() => document.querySelector('.modal input'));
    const input = document.querySelector<HTMLInputElement>('.modal input.flow-name')!;
    await fireEvent.input(input, { target: { value: 'login' } });
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'flowAction'
    );
    expect((req!.data as { payload: { flowType: string; action: string; name: string } }).payload).toEqual({
      flowType: 'feature', action: 'start', name: 'login',
    });
  });

  it.each([['origin/feat', undefined], [undefined, 'origin']])('PushModal — names the branch when it is not the current one (upstream %s)', async (upstream, remote) => {
    commonBranchState();
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    branchStore.branches = [...branchStore.branches, { name: 'feat', current: false, ahead: 1, behind: 0, hash: 'f1', upstream }];
    render(App);
    modalStore.openPush('origin', null, 'feat');
    const push = await waitUntil(() => document.querySelector<HTMLButtonElement>('.modal button.primary'));
    expect(document.querySelector('.modal-pill--source')?.textContent).toContain('feat');
    globalThis.__postedMessages = [];
    await fireEvent.click(push!);
    const sent = globalThis.__postedMessages.map(m => m.data as { type: string; payload?: unknown }).find(m => m.type === 'push');
    expect(sent?.payload).toMatchObject({ branch: 'feat', remote, setUpstream: !!remote });
  });

  it('PushModal — onPush posts push and marks the push as running', async () => {
    commonBranchState();
    render(App);
    modalStore.openPush('origin');
    await waitUntil(() => document.querySelector('.modal button.primary'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'push'
    )).toBe(true);
    expect(uiStore.operating).toBe('push');
  });

  it('TagDetailsModal — onClose closes the modal (clears tagDetails)', async () => {
    const { container } = render(App);
    postFromHost('tagDetailsData', { name: 'v1.0', hash: 'h', message: 'notes', isAnnotated: true });
    await waitUntil(() => container.textContent?.includes('v1.0'));
    // Modal close button (X in header) or the Close text button inside form-actions
    const closeBtn = document.querySelector<HTMLButtonElement>('.modal .form-actions button')!;
    await fireEvent.click(closeBtn);
    await waitFor(() => expect(document.querySelector('.modal')).toBeNull());
    expect(modalStore.tagDetails.show).toBe(false);
  });

  it('AddWorktreeModal — onAdd posts worktreeAdd', async () => {
    // No worktree holds `main` here, so the modal offers it as an existing branch.
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' },
    ];
    render(App);
    postFromHost('showModal', { modal: 'addWorktree', defaultPath: '/wt' });
    await waitUntil(() => document.querySelector('.modal button.primary'));
    await fireEvent.input(document.querySelector<HTMLInputElement>('.modal #wt-location')!, { target: { value: '/wt/feat-x' } });
    const primary = document.querySelector<HTMLButtonElement>('.modal button.primary')!;
    expect(primary.disabled).toBe(false);
    globalThis.__postedMessages = [];
    await fireEvent.click(primary);
    expect(globalThis.__postedMessages.find(m => (m.data as { type?: string }).type === 'worktreeAdd')?.data)
      .toMatchObject({ payload: { path: '/wt/feat-x', branch: 'main' } });
  });

  it('BisectBanner — onReset posts bisectReset', async () => {
    render(App);
    postFromHost('bisectState', { state: { phase: 'found', culprit: 'abcdef1', subject: 'x' } });
    const reset = await waitUntil(() => document.querySelector<HTMLButtonElement>('.bisect-banner .bisect-reset'));
    globalThis.__postedMessages = [];
    await fireEvent.click(reset);
    expect(globalThis.__postedMessages.map(m => (m.data as { type?: string }).type)).toEqual(['bisectReset']);
  });
});

describe('App — modal cancel/close callbacks', () => {
  // Each test opens a modal via store, clicks the dedicated header X button
  // (.modal-close) or the cancel button in form-actions, then verifies the
  // modal closes WITHOUT firing its action handler.

  async function clickHeaderClose() {
    const btn = document.querySelector<HTMLButtonElement>('.modal .modal-close');
    expect(btn).not.toBeNull();
    await fireEvent.click(btn!);
  }

  function commonRemotes() {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h', upstream: 'origin/main' },
    ];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
  }

  it('the X button closes each modal without posting its action', async () => {
    commonRemotes();
    render(App);
    postFromHost('flowStatus', {
      cli: 'next', initialized: true,
      config: CLASSIC_FLOW,
    });
    const opens: Record<string, () => void> = {
      fetch: () => modalStore.openFetch('origin'),
      pull: () => modalStore.openPull(),
      push: () => modalStore.openPush('origin'),
      merge: () => modalStore.openMerge('feat', 'main'),
      createBranch: () => modalStore.openCreateBranch('HEAD'),
      createTag: () => modalStore.openCreateTag('HEAD'),
      stashSave: () => modalStore.openStashSave(),
      stashApply: () => modalStore.openStashApply({ hash: 'h0', index: 0, message: 'wip' }, false),
      renameBranch: () => modalStore.openRenameBranch('old'),
      checkoutRemote: () => modalStore.openCheckoutRemote('origin/feat', 'feat'),
      setUpstream: () => modalStore.openSetUpstream('main', 'origin/main'),
      pushTag: () => modalStore.openPushTag('v1.0', 'origin'),
      deleteRemoteBranch: () => modalStore.openDeleteRemoteBranch('origin', 'feat'),
      removeWorktree: () => modalStore.openRemoveWorktree('/wt', 'feat'),
      flowInit: () => modalStore.openFlowInit(),
      flowStart: () => modalStore.openFlowStart('feature'),
      flowFinish: () => modalStore.openFlowFinish('feature', 'feature/login'),
    };
    for (const [name, open] of Object.entries(opens)) {
      open();
      await waitUntil(() => document.querySelector('.modal'));
      globalThis.__postedMessages = [];
      await clickHeaderClose();
      expect(modalStore.anyOpen, `${name} closes`).toBe(false);
      // Closing may call off the conflict check the modal started.
      const posted = globalThis.__postedMessages.map(m => (m.data as { type: string }).type);
      expect(posted.filter(type => type !== 'cancelConflictPrediction'), `${name} posts nothing`).toEqual([]);
      await waitUntil(() => !document.querySelector('.modal'));
    }
  });

  it('AbortConfirm modal X closes the modal without posting abortOperation', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.conflict-banner .banner-btn.danger')!);
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(document.querySelector('.modal')).toBeNull();
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'abortOperation'
    )).toBe(false);
  });
});

describe('App — checkout-remote dirty options', () => {
  it('sends the chosen way to handle local changes along with the checkout', async () => {
    render(App);
    // dirty=true so the local-changes radios render.
    modalStore.openCheckoutRemote('origin/feat', 'feat', true);
    await waitUntil(() => document.querySelector('.modal button.primary'));
    await fireEvent.click(document.querySelector<HTMLInputElement>('input[type="radio"][value="discard"]')!);
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.danger-btn')!);
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual(
      { type: 'createBranch', payload: expect.objectContaining({ checkout: true, localChanges: 'discard' }) });
  });
});
