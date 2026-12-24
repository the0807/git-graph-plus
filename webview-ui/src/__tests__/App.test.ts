import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { replyToLatest, postFromHost, settle } from './host-reply';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import App from '../App.svelte';
import { tick } from 'svelte';
import { i18n, t } from '../lib/i18n/index.svelte';
import { commitStore } from '../lib/stores/commits.svelte';
import { branchStore } from '../lib/stores/branches.svelte';
import { uiStore } from '../lib/stores/ui.svelte';
import { modalStore } from '../lib/stores/modals.svelte';
import { graphColorsStore } from '../lib/stores/graph-colors.svelte';
import { DEFAULT_GRAPH_COLORS } from '../lib/utils/graph-color';
import { waitUntil } from './wait-until';
import type { Commit } from '../lib/types';
import type { ShowModalPayload } from '../../../src/utils/message-bus';
import { makeCommit } from './commit-fixture';
import { CLASSIC_FLOW } from './flow-config';

// setup.ts resets every store to its defaults; App's tests start with
// auto-loading off so a render doesn't ask for more history by itself.
beforeEach(() => {
  // On by default; App tests that scroll would otherwise load more.
  uiStore.autoLoadHistory = false;
});

describe('App — initial requests', () => {
  it('posts getLog, getBranches and getRepoList on mount', async () => {
    render(App);
    await waitFor(() => {
      const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
      expect(types).toContain('getLog');
      expect(types).toContain('getBranches');
      expect(types).toContain('getRepoList');
    });
    // The panel is already discovering repos; mounting doesn't force a rescan.
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'getRepoList' });
  });
});

describe('App — message handling', () => {
  it('logData updates commitStore via setData', async () => {
    render(App);
    postFromHost('logData', { commits: [], hasMore: false, currentLimit: 100 });
    await waitFor(() => {
      expect(commitStore.currentLimit).toBe(100);
    });
  });

  it('clears a selection whose commit disappears from a refreshed log (issue #74)', async () => {
    render(App);
    uiStore.selectCommit('deadbeef');
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('deadbeef'));

    // A refresh that no longer contains the selected commit (e.g. after a
    // rebase/amend) must clear the selection rather than leaving the bottom
    // panel open and empty.
    postFromHost('logData', { commits: [], hasMore: false, currentLimit: 100 });

    await waitFor(() => expect(uiStore.selectedCommitHash).toBeNull());
  });

  it('exits fullscreen when a refresh drops the selected commit (issue #74)', async () => {
    render(App);
    uiStore.selectCommit('deadbeef');
    uiStore.commitDetailFullscreen = true;
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('deadbeef'));

    postFromHost('logData', { commits: [], hasMore: false, currentLimit: 100 });

    await waitFor(() => expect(uiStore.selectedCommitHash).toBeNull());
    expect(uiStore.commitDetailFullscreen).toBe(false);
  });

  it('keeps the detail panel closed while the selected commit is not loaded (issue #74)', async () => {
    // e.g. a parent link pointing outside the loaded range: the hash is
    // selected but no commit for it exists in the store.
    uiStore.selectCommit('notloaded');
    const { container } = render(App);
    await waitFor(() => expect(container.querySelector('.graph-area')).not.toBeNull());
    expect(container.querySelector('.bottom-area')).toBeNull();
    expect(container.querySelector('.resize-handle-h')).toBeNull();
  });

  it('shows the graph instead of a blank fullscreen pane when the selected commit is not loaded (issue #74)', async () => {
    uiStore.selectCommit('notloaded');
    uiStore.commitDetailFullscreen = true;
    const { container } = render(App);
    await waitFor(() => expect(container.querySelector('.graph-area')).not.toBeNull());
    expect(container.querySelector('.bottom-area')).toBeNull();
  });

  it('branchData updates branchStore', async () => {
    render(App);
    postFromHost('branchData', {
      branches: [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }],
      tags: [],
      remotes: [{ name: 'origin', fetchUrl: '', pushUrl: '' }],
      stashes: [],
      worktrees: [], head: { detached: false, hash: '' },
    });
    await waitFor(() => {
      expect(branchStore.currentBranch?.name).toBe('main');
      expect(branchStore.remotes[0].name).toBe('origin');
    });
  });

  it('setLocale switches the i18n locale', async () => {
    render(App);
    postFromHost('setLocale', { locale: 'ko' });
    await waitFor(() => {
      expect(i18n.locale).toBe('ko');
    });
  });

  it('setBadgeBarThickness updates uiStore.badgeBarWidth and the CSS var', async () => {
    render(App);
    postFromHost('setBadgeBarThickness', { width: 6 });
    await waitFor(() => {
      expect(uiStore.badgeBarWidth).toBe(6);
      expect(document.documentElement.style.getPropertyValue('--badge-bar-width')).toBe('6px');
    });
  });

  it("setGraphColors puts the scheme's role colors and the first lane color in CSS vars", async () => {
    render(App);
    const roles = { source: '#228833', target: '#4477aa', tag: '#c28600', worktree: '#1d99e0' };
    postFromHost('setGraphColors', { colors: ['#123456', '#654321'], roles });
    try {
      await waitFor(() => {
        const css = document.documentElement.style;
        expect(css.getPropertyValue('--role-source')).toBe('#228833');
        expect(css.getPropertyValue('--role-target')).toBe('#4477aa');
        expect(css.getPropertyValue('--role-tag')).toBe('#c28600');
        expect(css.getPropertyValue('--role-worktree')).toBe('#1d99e0');
        expect(css.getPropertyValue('--role-branch')).toBe('#123456');
      });
    } finally {
      graphColorsStore.set([...DEFAULT_GRAPH_COLORS]);
    }
  });

  it('repoList populates uiStore.repos and activeRepo', async () => {
    render(App);
    postFromHost('repoList', {
      repos: [{ path: '/r/a', name: 'a', type: 'root' }],
      active: '/r/a',
    });
    await waitFor(() => {
      expect(uiStore.repos.length).toBe(1);
      expect(uiStore.activeRepo).toBe('/r/a');
    });
  });

  it('closes an open modal when another repository becomes active, but not on a refreshed list', async () => {
    render(App);
    const repos = [{ path: '/r/a', name: 'a', type: 'root' as const }, { path: '/r/b', name: 'b', type: 'root' as const }];
    postFromHost('repoList', { repos, active: '/r/a' });
    modalStore.openDeleteTag('v1');
    postFromHost('repoList', { repos, active: '/r/a' });
    expect(modalStore.anyOpen).toBe(true);
    postFromHost('repoList', { repos, active: '/r/b' });
    expect(modalStore.anyOpen).toBe(false);
  });

  it('repoList keeps the header on the active repo when the list is stale (issue #96)', async () => {
    // Reproduce the SCM repo-switch path: the extension posts repoList with the
    // new active path while the discovered list still only holds the old repo.
    const { container } = render(App);
    postFromHost('repoList', {
      repos: [{ path: 'C:\\repo\\alpha', name: 'alpha', type: 'root' }],
      active: 'C:\\repo\\alpha',
    });
    await waitFor(() => {
      expect(container.querySelector('.repo-name')?.textContent?.trim()).toBe('alpha');
    });

    postFromHost('repoList', {
      repos: [{ path: 'C:\\repo\\alpha', name: 'alpha', type: 'root' }],
      active: 'C:\\repo\\beta',
    });
    await waitFor(() => {
      expect(uiStore.activeRepo).toBe('C:\\repo\\beta');
      expect(container.querySelector('.repo-name')?.textContent?.trim()).toBe('beta');
    });
  });

  it('notGitRepo flips commitStore.notGitRepo', async () => {
    render(App);
    postFromHost('notGitRepo');
    await waitFor(() => {
      expect(commitStore.notGitRepo).toBe(true);
    });
  });

  it('error message surfaces via uiStore and closes only the modal still waiting on it', async () => {
    // User details stays open while it saves; a Delete Branch modal open now
    // is a new one (the failed one closed when it posted) and must survive.
    modalStore.openUserDetails();
    modalStore.openDeleteBranch('feat');
    render(App);
    postFromHost('error', { message: 'boom', source: 'setUserDetails' });
    await waitFor(() => {
      expect(uiStore.errorMessage).toBe('boom');
      expect(modalStore.userDetails.show).toBe(false);
      expect(modalStore.deleteBranch.show).toBe(true);
    });
  });

  it('error without a source leaves all modals open', async () => {
    // Unscoped errors (e.g. a background getStats failure) used to close
    // every modal indiscriminately. Now they should leave them alone.
    modalStore.openCreateBranch('main');
    render(App);
    postFromHost('error', { message: 'background blew up' });
    await waitFor(() => {
      expect(uiStore.errorMessage).toBe('background blew up');
      expect(modalStore.createBranch.show).toBe(true);
    });
  });

  it('conflictData renders the conflict banner', async () => {
    const { container } = render(App);
    postFromHost('conflictData', {
      operation: 'merge',
      files: [{ path: 'a.ts', resolved: false }, { path: 'b.ts', resolved: true }],
    });
    await waitFor(() => {
      expect(container.querySelector('.conflict-banner')).not.toBeNull();
    });
  });

  it('names a cherry-pick conflict in the banner (the host sends cherry-pick)', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'cherry-pick', files: [{ path: 'a.ts', resolved: false }] });
    await waitFor(() => {
      expect(container.querySelector('.conflict-banner')?.textContent).toContain('Cherry-pick Conflict');
    });
  });

  it('offers no abort or continue for a conflict of local changes, which has no operation', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'local-changes', files: [{ path: 'a.ts', resolved: false }] });
    await waitFor(() => expect(container.querySelector('.conflict-banner')?.textContent).toContain('Local Changes Conflict'));
    expect(container.querySelector('.conflict-actions')).toBeNull();
    expect(container.querySelector('.conflict-stage-hint')).not.toBeNull();
  });

  it('conflict keeps the search bar visible (issue #69)', async () => {
    const { container } = render(App);
    await waitFor(() => expect(container.querySelector('.search-input')).not.toBeNull());
    postFromHost('conflictData', {
      operation: 'rebase',
      files: [{ path: 'a.ts', resolved: false }],
    });
    await waitFor(() => {
      expect(container.querySelector('.conflict-banner')).not.toBeNull();
      expect(container.querySelector('.search-input')).not.toBeNull();
    });
  });

  it('drops the conflict and pause banners of the repo it switches away from', async () => {
    const { container } = render(App);
    const repos = [{ path: '/r/a', name: 'a', type: 'root' as const }, { path: '/r/b', name: 'b', type: 'root' as const }];
    postFromHost('repoList', { repos, active: '/r/a' });
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitFor(() => expect(container.querySelector('.rebase-pause-banner')).not.toBeNull());
    // The same repo again (a rescan) keeps it.
    postFromHost('repoList', { repos, active: '/r/a' });
    await tick();
    expect(container.querySelector('.rebase-pause-banner')).not.toBeNull();
    postFromHost('repoList', { repos, active: '/r/b' });
    // A leaving banner stays in the DOM, inert, while its slide-out runs.
    await waitFor(() => expect(container.querySelector('.rebase-pause-banner:not([inert])')).toBeNull());
    expect(container.querySelector('.conflict-banner:not([inert])')).toBeNull();
  });

  it('keeps a conflict that arrives before the first repo list', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    postFromHost('repoList', { repos: [{ path: '/r/a', name: 'a', type: 'root' }], active: '/r/a' });
    await waitFor(() => expect(uiStore.activeRepo).toBe('/r/a'));
    expect(container.querySelector('.conflict-banner')).not.toBeNull();
  });

  it('operationPaused with rebase shows the rebase pause banner', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitFor(() => {
      expect(container.querySelector('.rebase-pause-banner')).not.toBeNull();
    });
  });

  it('operationPaused names a cherry-pick with commits left', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'cherry-pick' });
    await waitFor(() => expect(container.querySelector('.rebase-pause-banner')?.textContent)
      .toContain(t('sequence.pause.message', { operation: t('conflict.op.cherryPick') })));
  });

  it('a bisect state hides the search bar (replaced by banner)', async () => {
    const { container } = render(App);
    // SearchBar is visible by default
    await waitFor(() => expect(container.querySelector('.search-input')).not.toBeNull());
    postFromHost('bisectState', { state: { phase: 'found', culprit: 'abcdef1', subject: 'x' } });
    // App renders SearchBar only when no bisect is in progress — once one is,
    // the search bar is unmounted.
    await waitFor(() => {
      expect(container.querySelector('.search-input')).toBeNull();
    });
  });
});

describe('App — keyboard shortcuts', () => {
  it('Ctrl+1 / 2 / 3 switch to the graph, reflog and stats views', async () => {
    render(App);
    for (const [key, view] of [['2', 'log'], ['3', 'stats'], ['1', 'graph']]) {
      await fireEvent.keyDown(window, { key, ctrlKey: true });
      expect(uiStore.viewMode).toBe(view);
    }
  });

  it('Ctrl+R refreshes as the toolbar button does: log, refs, repos, LFS, with the spinner', async () => {
    render(App);
    globalThis.__postedMessages = [];
    await fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    expect(types).toEqual(expect.arrayContaining(['getLog', 'getBranches', 'getRepoList', 'getLfsFiles']));
    expect(uiStore.operating).toBe('refresh');
  });

  it('Ctrl+R leaves a running push alone, as the disabled toolbar button does', async () => {
    render(App);
    uiStore.operating = 'push';
    globalThis.__postedMessages = [];
    await fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    expect(uiStore.operating).toBe('push');
    expect(globalThis.__postedMessages.map(m => (m.data as { type?: string }).type)).not.toContain('getLog');
  });

  it('Ctrl shortcuts do nothing while a modal is open', async () => {
    render(App);
    uiStore.viewMode = 'graph';
    modalStore.openDeleteBranch('feat');
    try {
      globalThis.__postedMessages = [];
      await fireEvent.keyDown(window, { key: '2', ctrlKey: true });
      await fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
      expect(uiStore.viewMode).toBe('graph');
      const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
      expect(types).not.toContain('getLog');
    } finally {
      modalStore.closeAll();
    }
  });

  it('Escape clears commit selection when no modal is open and panel is visible', async () => {
    uiStore.selectedCommitHash = 'h1';
    uiStore.showBottomPanel = true;
    render(App);
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(uiStore.selectedCommitHash).toBeNull();
    expect(uiStore.showBottomPanel).toBe(false);
  });

  it('Escape deselects a selected file first, leaving the panel open', async () => {
    uiStore.selectedCommitHash = 'h1';
    uiStore.showBottomPanel = true;
    uiStore.commitFileSelected = true;
    const before = uiStore.clearCommitFileSelectionSignal;
    render(App);
    await fireEvent.keyDown(window, { key: 'Escape' });
    // Requested a file-selection clear …
    expect(uiStore.clearCommitFileSelectionSignal).toBe(before + 1);
    // … but did not close the panel or clear the commit.
    expect(uiStore.showBottomPanel).toBe(true);
    expect(uiStore.selectedCommitHash).toBe('h1');
  });

  it('Escape exits commit-detail fullscreen first, then clears selection on next Escape', async () => {
    uiStore.selectedCommitHash = 'h1';
    uiStore.commitDetailFullscreen = true;
    render(App);
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(uiStore.commitDetailFullscreen).toBe(false);
    expect(uiStore.selectedCommitHash).toBe('h1');
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(uiStore.selectedCommitHash).toBeNull();
  });

  it('Ctrl+F focuses the search input', async () => {
    render(App);
    const input = document.querySelector<HTMLInputElement>('.search-input');
    expect(input).not.toBeNull();
    const focusSpy = vi.spyOn(input!, 'focus');
    await fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    expect(focusSpy).toHaveBeenCalled();
  });
});

describe('App — conflict banner', () => {
  it('resolve button is disabled while any file is unresolved', async () => {
    const { container } = render(App);
    postFromHost('conflictData', {
      operation: 'merge',
      files: [{ path: 'a.ts', resolved: false }, { path: 'b.ts', resolved: true }],
    });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    const resolveBtn = container.querySelector<HTMLButtonElement>('.conflict-actions .success')!;
    expect(resolveBtn.disabled).toBe(true);
  });

  it('resolve button enables and posts continueOperation when all files resolved', async () => {
    const { container } = render(App);
    postFromHost('conflictData', {
      operation: 'rebase',
      files: [{ path: 'a.ts', resolved: true }],
    });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    const resolveBtn = container.querySelector<HTMLButtonElement>('.conflict-actions .success')!;
    expect(resolveBtn.disabled).toBe(false);
    globalThis.__postedMessages = [];
    await fireEvent.click(resolveBtn);
    const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    expect(types).toContain('continueOperation');
  });

  it('keeps the banner until the extension reports the outcome', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: true }] });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.conflict-actions .success')!);
    const types = () => globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    // No optimistic dismissal or success toast on click.
    expect(types()).toEqual(['continueOperation']);
    expect(container.querySelector('.conflict-banner')).not.toBeNull();
    const btn = container.querySelector<HTMLButtonElement>('.conflict-actions .success')!;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    // A double click while waiting must not continue twice.
    await fireEvent.click(btn);
    expect(types().filter(x => x === 'continueOperation')).toHaveLength(1);

    postFromHost('operationComplete', { operation: 'continue' });
    await waitFor(() => expect(types()).toContain('showNotification'));
  });

  it('re-enables the banner when continuing fails', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: true }] });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.conflict-actions .success')!);
    globalThis.__postedMessages = [];
    postFromHost('error', { message: 'hook failed', source: 'continueOperation' });
    await waitFor(() => expect(container.querySelector<HTMLButtonElement>('.conflict-actions .success')!.disabled).toBe(false));
    expect(container.querySelector('.conflict-banner')).not.toBeNull();
    expect(globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'showNotification')).toBe(false);
  });

  it('keeps the banner after confirming abort until the extension reports the outcome', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.conflict-actions .danger')!);
    const confirm = await waitFor(() => {
      const btn = document.querySelector<HTMLButtonElement>('.form-actions .danger-btn');
      expect(btn).toBeTruthy();
      return btn!;
    });
    globalThis.__postedMessages = [];
    await fireEvent.click(confirm);
    expect(globalThis.__postedMessages.map(m => (m.data as { type?: string }).type)).toEqual(['abortOperation']);
    expect(container.querySelector('.conflict-banner')).not.toBeNull();
    const abortBtn = container.querySelector<HTMLButtonElement>('.conflict-actions .danger')!;
    expect(abortBtn.disabled).toBe(true);
    expect(abortBtn.getAttribute('aria-busy')).toBe('true');

    postFromHost('error', { message: 'could not abort', source: 'abortOperation' });
    await waitFor(() => expect(container.querySelector<HTMLButtonElement>('.conflict-actions .danger')!.disabled).toBe(false));
  });

  it('clicking a conflict file opens it via openConflictFile', async () => {
    const { container } = render(App);
    postFromHost('conflictData', {
      operation: 'merge',
      files: [{ path: 'src/a.ts', resolved: false }],
    });
    await waitUntil(() => container.querySelector('.conflict-file'));
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.conflict-file')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'openConflictFile'
    );
    expect((req!.data as { payload: { file: string } }).payload.file).toBe('src/a.ts');
  });

  it('clicking the inline check stages the file (resolved hint)', async () => {
    const { container } = render(App);
    postFromHost('conflictData', {
      operation: 'merge',
      files: [{ path: 'a.ts', resolved: false }],
    });
    await waitUntil(() => container.querySelector('.conflict-stage-hint'));
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector('.conflict-stage-hint')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'stageFile'
    );
    expect((req!.data as { payload: { file: string } }).payload.file).toBe('a.ts');
  });

  it('the resolved hint is its own button, not nested in the open-file button', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitUntil(() => container.querySelector('.conflict-stage-hint'));
    const hint = container.querySelector<HTMLElement>('.conflict-stage-hint')!;
    expect(hint.tagName).toBe('BUTTON');
    expect(hint.closest('.conflict-file')).toBeNull();
    expect(container.querySelector('.conflict-file button, .conflict-file [role="button"]')).toBeNull();
    globalThis.__postedMessages = [];
    await fireEvent.click(hint);
    const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    expect(types).toEqual(['stageFile']);
  });

  it('an operationComplete that ends the conflict clears the banner', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitFor(() => expect(container.querySelector('.conflict-banner')).not.toBeNull());
    postFromHost('operationComplete', { operation: 'abort' });
    await tick();
    expect(container.querySelector('.conflict-banner:not([inert])')).toBeNull();
  });

  it('an unrelated operationComplete (a copied hash) keeps the conflict banner', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitFor(() => expect(container.querySelector('.conflict-banner')).not.toBeNull());
    postFromHost('operationComplete', { operation: 'copied' });
    await tick();
    // An outroing banner stays in the DOM, marked inert, until its slide ends.
    expect(container.querySelector('.conflict-banner:not([inert])')).not.toBeNull();
  });
});

describe('App — rebase pause banner', () => {
  it('stays busy through an unrelated operationComplete and still reports the continue', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitUntil(() => container.querySelector('.rebase-pause-banner'));
    const btns = () => container.querySelectorAll<HTMLButtonElement>('.rebase-pause-banner button');
    await fireEvent.click(btns()[0]); // continue
    postFromHost('operationComplete', { operation: 'copied' });
    await tick();
    expect(btns()[0].disabled).toBe(true);
    globalThis.__postedMessages = [];
    postFromHost('operationComplete', { operation: 'continue' });
    await tick();
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string; payload?: { message?: string } }).type === 'showNotification'
        && (m.data as { payload: { message: string } }).payload.message !== t('copiedToClipboard'),
    )).toBe(true);
  });

  it('continue button posts continueOperation', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitUntil(() => container.querySelector('.rebase-pause-banner'));
    globalThis.__postedMessages = [];
    const btns = container.querySelectorAll<HTMLButtonElement>('.rebase-pause-banner button');
    await fireEvent.click(btns[0]); // continue
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'continueOperation'
    )).toBe(true);
  });

  it('abort keeps the pause banner busy until the extension reports the outcome', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitUntil(() => container.querySelector('.rebase-pause-banner'));
    const btns = container.querySelectorAll<HTMLButtonElement>('.rebase-pause-banner button');
    await fireEvent.click(btns[1]); // abort
    await fireEvent.click(await waitUntil(() => container.querySelector<HTMLButtonElement>('.form-actions .danger-btn')));
    expect(container.querySelector('.rebase-pause-banner')).not.toBeNull();
    expect(btns[0].disabled).toBe(true);
    expect(btns[1].getAttribute('aria-busy')).toBe('true');
  });

  it('abort asks first, then posts abortOperation', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitUntil(() => container.querySelector('.rebase-pause-banner'));
    globalThis.__postedMessages = [];
    const btns = container.querySelectorAll<HTMLButtonElement>('.rebase-pause-banner button');
    await fireEvent.click(btns[1]); // abort
    const aborts = () => globalThis.__postedMessages.filter(m => (m.data as { type?: string }).type === 'abortOperation').length;
    const confirm = await waitUntil(() => container.querySelector<HTMLButtonElement>('.form-actions .danger-btn'));
    expect(aborts()).toBe(0);
    await fireEvent.click(confirm);
    expect(aborts()).toBe(1);
  });
});

describe('App — error bar', () => {
  it('dismiss button clears uiStore.errorMessage', async () => {
    const { container } = render(App);
    postFromHost('error', { message: 'boom' });
    await waitUntil(() => container.querySelector('.error-bar'));
    expect(container.querySelector('.error-bar')!.getAttribute('role')).toBe('alert');
    expect(uiStore.errorMessage).toBe('boom');
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.error-dismiss')!);
    expect(uiStore.errorMessage).toBeNull();
  });
});

describe('App — a failed log read', () => {
  it('ends Load more, so it can be tried again', async () => {
    render(App);
    commitStore.setLoadingMore(true);
    postFromHost('error', { message: 'git log failed', source: 'getLog' });
    await waitFor(() => expect(commitStore.loadingMore).toBe(false));
  });

  it('is the only error that ends the graph\'s loading', async () => {
    render(App);
    commitStore.setLoading(true);
    postFromHost('error', { message: 'fetch failed', source: 'fetch' });
    await waitFor(() => expect(uiStore.errorMessage).toBe('fetch failed'));
    expect(commitStore.loading).toBe(true);
  });
});

describe('App — view mode rendering', () => {
  it('viewMode=log renders Reflog instead of graph/search', async () => {
    const { container } = render(App);
    uiStore.viewMode = 'log';
    await waitFor(() => {
      // Reflog has its own search bar with the reflog placeholder
      expect(container.querySelector('.log-container')).not.toBeNull();
    });
  });

  it('viewMode=stats renders StatsView', async () => {
    const { container } = render(App);
    uiStore.viewMode = 'stats';
    await waitFor(() => {
      expect(container.querySelector('.stats-container')).not.toBeNull();
    });
  });
});

describe('App — reflog Show in Graph', () => {
  const commitRow = (hash: string) => makeCommit(hash);

  function deliverReflog(hash: string) {
    replyToLatest('getReflog', 'reflogData', {
      entries: [{
        hash,
        shortHash: hash.slice(0, 7),
        selector: 'HEAD@{0}',
        message: 'commit: x',
        date: new Date().toISOString(),
        dangling: false,
      }],
      hasMore: false,
    });
  }

  async function clickShowInGraph(container: HTMLElement) {
    await waitFor(() => expect(container.querySelector('.reflog-row')).not.toBeNull());
    await fireEvent.contextMenu(container.querySelector('.reflog-row')!, { clientX: 10, clientY: 10 });
    const item = await waitFor(() => {
      const el = Array.from(document.querySelectorAll<HTMLButtonElement>('button, [role="menuitem"]'))
        .find(b => /show in graph/i.test(b.textContent ?? ''));
      expect(el).toBeDefined();
      return el!;
    });
    await fireEvent.click(item);
  }

  it('loaded commit: switches to graph and selects it without posting revealCommitInGraph', async () => {
    const { container } = render(App);
    commitStore.commits = [commitRow('aaaaaaa1')] as never;
    uiStore.viewMode = 'log';
    await waitFor(() => expect(container.querySelector('.log-container')).not.toBeNull());
    deliverReflog('aaaaaaa1');

    globalThis.__postedMessages = [];
    await clickShowInGraph(container);

    await waitFor(() => {
      expect(uiStore.viewMode).toBe('graph');
      expect(uiStore.selectedCommitHash).toBe('aaaaaaa1');
    });
    expect(globalThis.__postedMessages.some(
      m => (m.data as { type?: string }).type === 'revealCommitInGraph'
    )).toBe(false);
  });

  it('shows a revealed commit over the whole view when asked to', async () => {
    render(App);
    commitStore.commits = [commitRow('aaaaaaa1')] as never;
    postFromHost('revealCommit', { hash: 'aaaaaaa1', detailsTab: 'changes', fullscreen: true });
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('aaaaaaa1'));
    expect(uiStore.commitDetailFullscreen).toBe(true);

    // Another commit to show in the graph, which must not stay covered.
    postFromHost('revealCommit', { hash: 'aaaaaaa1' });
    expect(uiStore.commitDetailFullscreen).toBe(false);
    // Unless the user chose the full screen.
    uiStore.commitDetailFullscreen = true;
    postFromHost('revealCommit', { hash: 'aaaaaaa1' });
    expect(uiStore.commitDetailFullscreen).toBe(true);
    uiStore.commitDetailFullscreen = false;
  });

  it('unloaded commit: switches to graph and posts revealCommitInGraph with the hash', async () => {
    const { container } = render(App);
    uiStore.viewMode = 'log';
    await waitFor(() => expect(container.querySelector('.log-container')).not.toBeNull());
    deliverReflog('deadbeef1234');

    globalThis.__postedMessages = [];
    await clickShowInGraph(container);

    expect(uiStore.viewMode).toBe('graph');
    const msg = globalThis.__postedMessages.find(
      m => (m.data as { type?: string }).type === 'revealCommitInGraph'
    ) as { data: { payload: { hash: string } } } | undefined;
    expect(msg).toBeDefined();
    expect(msg!.data.payload.hash).toBe('deadbeef1234');
  });

  function revealHiddenMessages() {
    return globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: { hash: string } })
      .filter(m => m.type === 'revealHidden');
  }

  it('hidden commit (#95): asks the extension to unhide it instead of pinning, then selects it', async () => {
    const { container } = render(App);
    postFromHost('logData', { commits: [commitRow('aaaaaaa1')], hasMore: false, currentLimit: 100, hiddenHashes: ['bbbbbbb2'] });
    uiStore.viewMode = 'log';
    await waitFor(() => expect(container.querySelector('.log-container')).not.toBeNull());
    deliverReflog('bbbbbbb2');

    globalThis.__postedMessages = [];
    await clickShowInGraph(container);

    expect(uiStore.viewMode).toBe('graph');
    expect(revealHiddenMessages()).toEqual([{ type: 'revealHidden', payload: { hash: 'bbbbbbb2' } }]);
    expect(globalThis.__postedMessages.some(
      m => (m.data as { type?: string }).type === 'revealCommitInGraph'
    )).toBe(false);

    postFromHost('logData', { commits: [commitRow('aaaaaaa1'), commitRow('bbbbbbb2')], hasMore: false, currentLimit: 100 });
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('bbbbbbb2'));
  });

  it('jump to HEAD while HEAD is folded (#95) unhides it first', async () => {
    const { container } = render(App);
    branchStore.head = { detached: false, hash: 'bbbbbbb2' };
    postFromHost('logData', { commits: [commitRow('aaaaaaa1')], hasMore: false, currentLimit: 100, hiddenHashes: ['bbbbbbb2'] });
    const btn = await waitFor(() => {
      const b = container.querySelector<HTMLButtonElement>('.head-btn:not(.reflog-btn):not(.simplify-btn)');
      expect(b).not.toBeNull();
      expect(b!.disabled).toBe(false);
      return b!;
    });
    globalThis.__postedMessages = [];
    await fireEvent.click(btn);
    expect(revealHiddenMessages()).toEqual([{ type: 'revealHidden', payload: { hash: 'bbbbbbb2' } }]);
  });

  it('jump to a visible HEAD does not ask to unhide anything', async () => {
    const { container } = render(App);
    const head = { ...commitRow('aaaaaaa1'), refs: [{ type: 'head' as const, name: 'main' }] };
    branchStore.head = { detached: false, hash: 'aaaaaaa1' };
    postFromHost('logData', { commits: [head], hasMore: false, currentLimit: 100 });
    const btn = await waitFor(() => {
      const b = container.querySelector<HTMLButtonElement>('.head-btn:not(.reflog-btn):not(.simplify-btn)');
      expect(b!.disabled).toBe(false);
      return b!;
    });
    globalThis.__postedMessages = [];
    await fireEvent.click(btn);
    expect(revealHiddenMessages()).toEqual([]);
  });

  it('logData with pinnedHash stores the pin, selects the commit, and shows the banner', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [commitRow('aaaaaaa1')], hasMore: false, currentLimit: 100,
      pinnedHash: 'aaaaaaa1',
    });
    await waitFor(() => {
      expect(uiStore.pinnedHash).toBe('aaaaaaa1');
      expect(uiStore.selectedCommitHash).toBe('aaaaaaa1');
      expect(container.querySelector('.pinned-banner')).not.toBeNull();
    });
    expect(container.querySelector('.pinned-banner')!.textContent ?? '').toContain('aaaaaaa');
  });

  it('a later logData without pinnedHash clears the pin', async () => {
    render(App);
    postFromHost('logData', { commits: [], hasMore: false, pinnedHash: 'aaaaaaa1' });
    await waitFor(() => expect(uiStore.pinnedHash).toBe('aaaaaaa1'));
    postFromHost('logData', { commits: [], hasMore: false });
    await waitFor(() => expect(uiStore.pinnedHash).toBeNull());
  });

  it('a fullRefresh also clears the pin (refreshAll restores the normal graph)', async () => {
    render(App);
    postFromHost('logData', { commits: [], hasMore: false, pinnedHash: 'aaaaaaa1' });
    await waitFor(() => expect(uiStore.pinnedHash).toBe('aaaaaaa1'));
    postFromHost('fullRefresh', {
      logData: { commits: [], hasMore: false, currentLimit: 50 },
      branchData: { branches: [], tags: [], remotes: [], stashes: [], worktrees: [], head: { detached: false, hash: '' } },
    });
    await waitFor(() => expect(uiStore.pinnedHash).toBeNull());
  });

  it('Clear dismisses the banner and posts getLog to restore the normal graph', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [], hasMore: false, currentLimit: 100, pinnedHash: 'aaaaaaa1',
    });
    await waitFor(() => expect(container.querySelector('.pinned-banner')).not.toBeNull());

    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.pinned-banner .banner-btn')!);

    expect(uiStore.pinnedHash).toBeNull();
    await waitFor(() => {
      expect(globalThis.__postedMessages.some(
        m => (m.data as { type?: string }).type === 'getLog'
      )).toBe(true);
    });
  });
});

describe('App — fullRefresh and tagDetails', () => {
  it('fullRefresh seeds both branch and log stores in one shot', async () => {
    render(App);
    postFromHost('fullRefresh', {
      logData: { commits: [], hasMore: false, currentLimit: 50, remoteFilter: ['origin'], branches: ['main'] },
      branchData: {
        branches: [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }],
        tags: [], remotes: [], stashes: [], worktrees: [], head: { detached: false, hash: '' },
      },
    });
    await waitFor(() => {
      expect(commitStore.currentLimit).toBe(50);
      expect(branchStore.currentBranch?.name).toBe('main');
    });
  });

  it('tagDetailsData opens TagDetailsModal with payload', async () => {
    const { container } = render(App);
    postFromHost('tagDetailsData', {
      name: 'v1.0',
      hash: 'h',
      message: 'release notes',
      isAnnotated: true,
    });
    await waitFor(() => {
      expect(container.textContent ?? '').toContain('v1.0');
    });
  });

  it('flowStatus stores the flow config so FlowFinish can use it', async () => {
    render(App);
    postFromHost('flowStatus', {
      cli: 'next', initialized: true,
      config: CLASSIC_FLOW,
    });
    // Now open the FlowFinish modal — it should render (depends on flowConfig)
    modalStore.openFlowFinish('feature', 'feature/x');
    await waitFor(() => {
      expect(document.querySelector('.modal')?.textContent ?? '').toContain('feature/x');
    });
  });
});

describe('App — operationComplete branches', () => {
  it('bisectReset clears the bisect banner', async () => {
    const { container } = render(App);
    postFromHost('bisectState', { state: { phase: 'found', culprit: 'abcdef1', subject: 'x' } });
    await waitFor(() => {
      expect(container.querySelector('.search-input')).toBeNull();
    });
    postFromHost('operationComplete', { operation: 'bisectReset' });
    await waitFor(() => {
      // SearchBar re-appears once the bisect is gone
      expect(container.querySelector('.search-input')).not.toBeNull();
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
    const rebase = globalThis.__postedMessages.map(m => m.data as { type?: string; payload?: { base: string; squashCount: number } })
      .find(m => m.type === 'interactiveRebase');
    expect(rebase?.payload).toMatchObject({ base: 'r', squashCount: 2 });
    expect(modalStore.squash.show).toBe(false);
  });

  it('fetch modal posts fetch and flips operating=fetch', async () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    render(App);
    modalStore.openFetch('origin');
    await waitFor(() => expect(document.querySelector('button.primary')).not.toBeNull());
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('button.primary')!);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'fetch'
    )).toBe(true);
    expect(uiStore.operating).toBe('fetch');
  });
});

describe('App — Toolbar refresh action', () => {
  it('toolbar refresh re-requests log, branches, repos with current filters', async () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    render(App);
    // Find the toolbar refresh button by its icon (order-independent)
    const refresh = document.querySelector<HTMLElement>('.toolbar-btn .codicon-refresh')
      ?.closest<HTMLButtonElement>('.toolbar-btn');
    expect(refresh).not.toBeNull();
    globalThis.__postedMessages = [];
    await fireEvent.click(refresh!);
    const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    expect(types).toContain('getLog');
    expect(types).toContain('getBranches');
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'getRepoList', payload: { rescan: true } });
    expect(uiStore.operating).toBe('refresh');
  });

  it('keeps the loaded graph up while refreshing, so the scroll position stays', async () => {
    render(App);
    commitStore.setLoading(false);
    await fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    expect(commitStore.loading).toBe(true);

    commitStore.setLoading(false);
    commitStore.commits = [makeCommit('a1')];
    uiStore.operating = null;
    await fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    expect(commitStore.loading).toBe(false);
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
    ['deleteRemoteTag', () => host({ modal: 'deleteRemoteTag', tagName: 'v9' }), { name: 'v9' }],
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
    const sent = globalThis.__postedMessages.map(m => m.data as { type: string; payload?: { push?: boolean } });
    expect(sent.find(m => m.type === 'createTag')?.payload?.push).toBe(true);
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

describe('App — bottom panel resize handle', () => {
  it('mousedown on resize handle starts a drag', async () => {
    uiStore.selectedCommitHash = 'h1';
    uiStore.showBottomPanel = true;
    commitStore.commits = [{
      hash: 'h1', abbreviatedHash: 'h1',
      author: { name: 'A', email: 'a@x.com', date: '' },
      committer: { name: 'A', email: 'a@x.com', date: '' },
      subject: 'fix', body: '', parents: [], refs: [],
    }];
    const { container } = render(App);
    await waitUntil(() => container.querySelector('.resize-handle-h'));
    const handle = container.querySelector<HTMLDivElement>('.resize-handle-h')!;
    const startRatio = uiStore.bottomPanelRatio;
    await fireEvent.mouseDown(handle, { clientY: 500 });
    // Move up → bottom panel ratio increases.
    await fireEvent.mouseMove(window, { clientY: 400, buttons: 1 });
    expect(uiStore.bottomPanelRatio).toBeGreaterThan(startRatio);
    await fireEvent.mouseUp(window);

    // The keyboard moves it too, and the graph's selection stays.
    const dragged = uiStore.bottomPanelRatio;
    await fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(uiStore.bottomPanelRatio).toBeLessThan(dragged);
    expect(handle.getAttribute('aria-valuenow')).toBe(String(Math.round(uiStore.bottomPanelRatio * 100)));
    expect(uiStore.selectedCommitHash).toBe('h1');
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
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.conflict-actions .banner-btn.danger')!);
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(document.querySelector('.modal')).toBeNull();
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'abortOperation'
    )).toBe(false);
  });
});

describe('App — filter change handlers', () => {
  function lastGetLog() {
    const msgs = globalThis.__postedMessages.filter(
      (m) => (m.data as { type?: string }).type === 'getLog'
    );
    return msgs.length ? (msgs[msgs.length - 1].data as { payload: Record<string, unknown> }).payload : null;
  }

  it('selecting a branch in the branch filter posts getLog with that branch', async () => {
    const { container } = render(App);
    postFromHost('branchData', {
      branches: [
        { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h1' },
        { name: 'feature', current: false, ahead: 0, behind: 0, hash: 'h2' },
      ],
      tags: [], remotes: [], stashes: [], worktrees: [], head: { detached: false, hash: '' },
    });
    // Branch filter is the second .filter-btn in the SearchBar.
    await waitUntil(() => container.querySelectorAll('.filter-btn').length >= 2);
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    const item = Array.from(container.querySelectorAll<HTMLButtonElement>('.dd-item'))
      .find(el => el.textContent?.includes('feature'))!;
    await fireEvent.click(item);
    await waitUntil(() => lastGetLog() !== null);
    expect((lastGetLog()!.branches as string[])).toContain('feature');
  });

  it('selecting a remote in the source filter posts getLog with that remoteFilter', async () => {
    const { container } = render(App);
    postFromHost('branchData', {
      branches: [],
      tags: [],
      remotes: [{ name: 'origin', fetchUrl: '', pushUrl: '' }],
      stashes: [], worktrees: [], head: { detached: false, hash: '' },
    });
    await waitUntil(() => container.querySelectorAll('.filter-btn').length >= 1);
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[0]);
    const item = Array.from(container.querySelectorAll<HTMLButtonElement>('.dd-item'))
      .find(el => el.textContent?.includes('origin'))!;
    await fireEvent.click(item);
    await waitUntil(() => lastGetLog() !== null);
    expect((lastGetLog()!.remoteFilter as string[])).toContain('origin');
  });

  it('applying a remote filter cross-filters out local branches from the branch filter', async () => {
    const { container } = render(App);
    postFromHost('branchData', {
      branches: [{ name: 'feature', current: false, ahead: 0, behind: 0, hash: 'h1' }],
      tags: [],
      remotes: [{ name: 'origin', fetchUrl: '', pushUrl: '' }],
      stashes: [], worktrees: [], head: { detached: false, hash: '' },
    });
    await waitUntil(() => container.querySelectorAll('.filter-btn').length >= 2);
    // 1) Select the local branch "feature" → branchFilter = ['feature'].
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    const branchItem = Array.from(container.querySelectorAll<HTMLButtonElement>('.dd-item'))
      .find(el => el.textContent?.includes('feature'))!;
    await fireEvent.click(branchItem);
    // 2) Apply a remote-only source filter (no 'local'). The local "feature"
    //    branch no longer matches, so the cross-filter must drop it.
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[0]);
    const remoteItem = Array.from(container.querySelectorAll<HTMLButtonElement>('.dd-item'))
      .find(el => el.textContent?.includes('origin'))!;
    await fireEvent.click(remoteItem);
    await waitUntil(() => lastGetLog() !== null);
    // branchFilter emptied → getLog carries no `branches`, only the remote filter.
    expect(lastGetLog()!.branches).toBeUndefined();
    expect((lastGetLog()!.remoteFilter as string[])).toContain('origin');
  });

  it('keeps "Current" in the branch filter while the source filter has local branches (#137)', async () => {
    const { container } = render(App);
    postFromHost('branchData', {
      branches: [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h1' }],
      tags: [],
      remotes: [{ name: 'origin', fetchUrl: '', pushUrl: '' }],
      stashes: [], worktrees: [], head: { detached: false, hash: 'h1' },
    });
    await waitUntil(() => container.querySelectorAll('.filter-btn').length >= 2);
    const pick = async (menu: number, label: string) => {
      globalThis.__postedMessages = [];
      if (!container.querySelectorAll('.filter-wrap')[menu]?.querySelector('.dd-item')) {
        await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[menu]);
      }
      const item = Array.from(container.querySelectorAll<HTMLButtonElement>('.dd-item')).find(el => el.textContent?.trim() === label)!;
      await fireEvent.click(item);
      await waitUntil(() => lastGetLog() !== null);
      return lastGetLog()!.branches;
    };
    expect(await pick(1, 'Current')).toEqual(['HEAD']);
    expect(await pick(0, 'Local')).toEqual(['HEAD']);
    // Local off, origin on: the checked-out branch is no longer in scope.
    await pick(0, 'origin');
    expect(await pick(0, 'Local')).toBeUndefined();
  });

  // #136: the host reads a getLog without filters as "no filter", so Load more
  // must carry them or the next page shows every branch.
  it('Load more keeps the branch and remote filters', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [makeCommit('h1')], hasMore: true, currentLimit: 100,
      branches: ['feature'], remoteFilter: ['origin'],
    });
    await waitUntil(() => container.querySelector('.load-more-btn'));
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.load-more-btn')!);
    expect(lastGetLog()).toEqual({
      limit: 100 + uiStore.loadMoreCount, branches: ['feature'], remoteFilter: ['origin'],
    });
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

describe('App — visibility-driven conflict refresh', () => {
  it('re-requests conflict status when the webview regains focus during a conflict', async () => {
    render(App);
    // A conflict is in progress.
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitUntil(() => document.querySelector('.conflict-banner'));
    globalThis.__postedMessages = [];
    // Regaining focus (document not hidden) should trigger a refreshConflicts.
    window.dispatchEvent(new Event('focus'));
    await waitUntil(() => globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'refreshConflicts'
    ));
  });

  it('does not refresh conflicts on focus when there is no conflict', async () => {
    render(App);
    await waitUntil(() => globalThis.__postedMessages.length > 0);
    globalThis.__postedMessages = [];
    window.dispatchEvent(new Event('focus'));
    // Give any handler a tick to run.
    await settle();
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'refreshConflicts'
    )).toBe(false);
  });
});

describe('App — search result highlighting', () => {
  const commitRow = (hash: string, subject: string) => makeCommit(hash, { subject });

  it('highlights matched rows and navigates to the first match on search', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [commitRow('aaaaaaa1', 'findme please'), commitRow('bbbbbbb2', 'unrelated')],
      paths: [], links: [], dots: [], commitLeftMargin: [], hasMore: false, currentLimit: 50,
    });
    const input = await waitUntil(() => container.querySelector<HTMLInputElement>('.search-input')!);
    await fireEvent.input(input, { target: { value: 'findme' } });
    // Enter with no prior matches runs doSearch → onResults + onNavigate, which
    // exercises App's handleSearchResults / handleSearchNavigate.
    await fireEvent.keyDown(container.querySelector('.search-input')!, { key: 'Enter' });
    await waitUntil(() => container.querySelector('.commit-row.search-match'));
    // The matching row is highlighted (handleSearchResults set searchMatchedHashes).
    expect(container.querySelector('.commit-row.search-match')).not.toBeNull();
    // The first match is the navigation target (handleSearchNavigate set searchNavigateHash).
    expect(container.querySelector('.commit-row.search-current')).not.toBeNull();
    // The non-matching row is dimmed.
    expect(container.querySelector('.commit-row.search-dim')).not.toBeNull();
  });

  it('drops the results when the search box goes away with another tab', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [commitRow('aaaaaaa1', 'findme please'), commitRow('bbbbbbb2', 'unrelated')],
      paths: [], links: [], dots: [], commitLeftMargin: [], hasMore: false, currentLimit: 50,
    });
    const input = await waitUntil(() => container.querySelector<HTMLInputElement>('.search-input')!);
    await fireEvent.input(input, { target: { value: 'findme' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    await waitUntil(() => container.querySelector('.commit-row.search-dim'));
    uiStore.viewMode = 'stats';
    await tick();
    uiStore.viewMode = 'graph';
    await waitUntil(() => container.querySelector('.commit-row'));
    expect(container.querySelector('.commit-row.search-dim')).toBeNull();
  });
});

describe('App — revealCommit from the extension (sidebar stash click)', () => {
  const row = (hash: string) => makeCommit(hash);

  it('selects a loaded commit, switches to the graph, and requests the Changes tab', async () => {
    render(App);
    commitStore.commits = [row('aaaaaaa1')] as never;
    uiStore.viewMode = 'stats';
    globalThis.__postedMessages = [];

    postFromHost('revealCommit', { hash: 'aaaaaaa1', detailsTab: 'changes' });

    await waitFor(() => {
      expect(uiStore.viewMode).toBe('graph');
      expect(uiStore.selectedCommitHash).toBe('aaaaaaa1');
      expect(uiStore.detailsTabRequest).toEqual({ hash: 'aaaaaaa1', tab: 'changes' });
    });
    expect(globalThis.__postedMessages.some(
      m => (m.data as { type?: string }).type === 'revealCommitInGraph'
    )).toBe(false);
  });

  it('keeps an already-selected commit selected instead of toggling it off', async () => {
    render(App);
    commitStore.commits = [row('aaaaaaa1')] as never;
    uiStore.selectCommit('aaaaaaa1');

    postFromHost('revealCommit', { hash: 'aaaaaaa1', detailsTab: 'changes' });

    await waitFor(() => expect(uiStore.detailsTabRequest).toEqual({ hash: 'aaaaaaa1', tab: 'changes' }));
    expect(uiStore.selectedCommitHash).toBe('aaaaaaa1');
  });

  it('waits for the first logData when the graph has not loaded yet', async () => {
    render(App);
    globalThis.__postedMessages = [];

    postFromHost('revealCommit', { hash: 'aaaaaaa1', detailsTab: 'changes' });
    await settle();
    expect(globalThis.__postedMessages.some(
      m => (m.data as { type?: string }).type === 'revealCommitInGraph'
    )).toBe(false);

    postFromHost('logData', { commits: [row('aaaaaaa1')], hasMore: false, currentLimit: 100 });
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('aaaaaaa1'));
  });

  it('marks the revealed row only as selected, not with the search highlight', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [row('aaaaaaa1'), row('bbbbbbb2')],
      paths: [], links: [], dots: [], commitLeftMargin: [], hasMore: false, currentLimit: 50,
    });
    await waitFor(() => expect(container.querySelectorAll('.commit-row').length).toBeGreaterThan(0));

    postFromHost('revealCommit', { hash: 'aaaaaaa1', detailsTab: 'changes' });
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('aaaaaaa1'));
    expect(container.querySelector('.commit-row.search-current')).toBeNull();

    // Selecting another commit leaves nothing marked on the revealed row.
    uiStore.selectCommit('bbbbbbb2');
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('bbbbbbb2'));
    expect(container.querySelector('.commit-row.search-current')).toBeNull();
  });

  it('does not leave a search highlight after a pinned reveal', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [row('aaaaaaa1')],
      paths: [], links: [], dots: [], commitLeftMargin: [], hasMore: false, currentLimit: 50,
      pinnedHash: 'aaaaaaa1',
    });
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('aaaaaaa1'));
    await waitFor(() => expect(container.querySelectorAll('.commit-row').length).toBeGreaterThan(0));
    expect(container.querySelector('.commit-row.search-current')).toBeNull();
  });
});

// A rebase or reset asks the refresh to reveal HEAD (revealHead on fullRefresh).
describe('App — following HEAD after a rebase or reset', () => {
  const row = (hash: string, head = false) => makeCommit(hash, { refs: head ? [{ type: 'head', name: 'main' }] : [] });
  const branchData = { branches: [], tags: [], remotes: [], stashes: [], worktrees: [], head: { detached: false, hash: '' } };
  function refresh(commits: Commit[], revealHead?: boolean) {
    postFromHost('fullRefresh', {
      logData: { commits, hasMore: false, currentLimit: 50 },
      branchData,
      ...(revealHead ? { revealHead } : {}),
    });
  }

  afterEach(() => { vi.restoreAllMocks(); });

  it('moves a selection the rebase rewrote away to the new HEAD and scrolls to it', async () => {
    render(App);
    refresh([row('old00001', true)]);
    await waitFor(() => expect(commitStore.headHash).toBe('old00001'));
    uiStore.selectCommit('old00001');

    refresh([row('new00001', true)], true);
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('new00001'));
    expect(uiStore.revealRequest?.hash).toBe('new00001');
  });

  it('keeps a selection still in the graph and only scrolls to HEAD', async () => {
    render(App);
    refresh([row('head0001', true), row('base0001')]);
    await waitFor(() => expect(commitStore.headHash).toBe('head0001'));
    uiStore.selectCommit('base0001');
    const reveal = uiStore.revealRequest;
    const ensureVisible = vi.spyOn(commitStore, 'ensureVisible');

    refresh([row('new00001', true), row('base0001')], true);
    await waitFor(() => expect(ensureVisible).toHaveBeenCalledWith('new00001', expect.any(Function)));
    expect(uiStore.selectedCommitHash).toBe('base0001');
    expect(uiStore.revealRequest).toBe(reveal);
  });

  it('leaves the view alone on a refresh that did not ask for it', async () => {
    render(App);
    refresh([row('head0001', true)]);
    await waitFor(() => expect(commitStore.headHash).toBe('head0001'));
    const ensureVisible = vi.spyOn(commitStore, 'ensureVisible');

    refresh([row('new00001', true)]);
    await waitFor(() => expect(commitStore.headHash).toBe('new00001'));
    expect(ensureVisible).not.toHaveBeenCalled();
  });
});
