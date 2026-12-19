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
import { avatarStore } from '../lib/stores/avatars.svelte';
import { dateFormatStore } from '../lib/stores/date-format.svelte';
import { graphColorsStore } from '../lib/stores/graph-colors.svelte';
import { DEFAULT_GRAPH_COLORS } from '../lib/utils/graph-color';
import { waitUntil } from './wait-until';
import type { Commit } from '../lib/types';
import { makeCommit } from './commit-fixture';


// setup.ts resets every store to its defaults; App's tests start with
// auto-loading off so a render doesn't ask for more history by itself.
beforeEach(() => {
  // On by default; App tests that scroll would otherwise load more.
  uiStore.autoLoadHistory = false;
});

describe('App — initial requests', () => {
  it('posts getLog, getBranches, getRepoList, and checkFlowStatus on mount', async () => {
    render(App);
    await waitFor(() => {
      const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
      expect(types).toContain('getLog');
      expect(types).toContain('getBranches');
      expect(types).toContain('getRepoList');
      expect(types).toContain('checkFlowStatus');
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

  it('setAvatarMode sets avatarStore.mode', async () => {
    render(App);
    postFromHost('setAvatarMode', { mode: 'off' });
    await waitFor(() => expect(avatarStore.enabled).toBe(false));
    postFromHost('setAvatarMode', { mode: 'local' });
    await waitFor(() => expect(avatarStore.mode).toBe('local'));
    postFromHost('setAvatarMode', { mode: 'online' });
    await waitFor(() => expect(avatarStore.mode).toBe('online'));
  });

  it('setDateFormat updates dateFormatStore', async () => {
    render(App);
    postFromHost('setDateFormat', { type: 'relative', format: 'custom', pattern: 'YYYY/MM/DD', locale: 'en-CA' });
    await waitFor(() => {
      expect(dateFormatStore.type).toBe('relative');
      expect(dateFormatStore.format).toBe('custom');
      expect(dateFormatStore.pattern).toBe('YYYY/MM/DD');
      expect(dateFormatStore.locale).toBe('en-CA');
    });
  });

  it('setGraphStyle updates uiStore.graphStyle', async () => {
    render(App);
    postFromHost('setGraphStyle', { style: 'angular' });
    await waitFor(() => {
      expect(uiStore.graphStyle).toBe('angular');
    });
  });

  it('setAutoLoadHistory updates uiStore.autoLoadHistory', async () => {
    render(App);
    postFromHost('setAutoLoadHistory', { enabled: true });
    await waitFor(() => {
      expect(uiStore.autoLoadHistory).toBe(true);
    });
    postFromHost('setAutoLoadHistory', { enabled: false });
    await waitFor(() => {
      expect(uiStore.autoLoadHistory).toBe(false);
    });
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

describe('App — showModal dispatcher', () => {
  it('showModal deleteBranch opens the delete branch modal', async () => {
    render(App);
    postFromHost('showModal', { modal: 'deleteBranch', branchName: 'feat' });
    await waitFor(() => {
      expect(modalStore.deleteBranch.show).toBe(true);
      expect(modalStore.deleteBranch.name).toBe('feat');
    });
  });

  it('showModal createBranch opens createBranch with HEAD startpoint', async () => {
    render(App);
    postFromHost('showModal', { modal: 'createBranch' });
    await waitFor(() => {
      expect(modalStore.createBranch.show).toBe(true);
      expect(modalStore.createBranch.startPoint).toBe('HEAD');
    });
  });

  it('showModal mergeBranch passes the source and current branch as target', async () => {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' },
    ];
    render(App);
    postFromHost('showModal', { modal: 'mergeBranch', branchName: 'feat' });
    await waitFor(() => {
      expect(modalStore.merge.show).toBe(true);
      expect(modalStore.merge.source).toBe('feat');
      expect(modalStore.merge.target).toBe('main');
    });
  });
});

describe('App — keyboard shortcuts', () => {
  it('Ctrl+1 switches to graph view', async () => {
    render(App);
    uiStore.viewMode = 'log';
    await fireEvent.keyDown(window, { key: '1', ctrlKey: true });
    expect(uiStore.viewMode).toBe('graph');
  });

  it('Ctrl+2 switches to log view', async () => {
    render(App);
    await fireEvent.keyDown(window, { key: '2', ctrlKey: true });
    expect(uiStore.viewMode).toBe('log');
  });

  it('Ctrl+3 switches to stats view', async () => {
    render(App);
    await fireEvent.keyDown(window, { key: '3', ctrlKey: true });
    expect(uiStore.viewMode).toBe('stats');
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
    expect(container.querySelector('.rebase-pause-banner')).not.toBeNull();
    expect(btns[0].disabled).toBe(true);
    expect(btns[1].getAttribute('aria-busy')).toBe('true');
  });

  it('abort button posts abortOperation', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitUntil(() => container.querySelector('.rebase-pause-banner'));
    globalThis.__postedMessages = [];
    const btns = container.querySelectorAll<HTMLButtonElement>('.rebase-pause-banner button');
    await fireEvent.click(btns[1]); // abort
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'abortOperation'
    )).toBe(true);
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
      installed: true, initialized: true,
      config: {
        productionBranch: 'main', developBranch: 'develop',
        featurePrefix: 'feature/', releasePrefix: 'release/',
        hotfixPrefix: 'hotfix/', versionTagPrefix: 'v',
      },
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

describe('App — showModal: remaining branches', () => {
  it('deleteTag', async () => {
    render(App);
    postFromHost('showModal', { modal: 'deleteTag', tagName: 'v1' });
    await waitFor(() => expect(modalStore.deleteTag.show).toBe(true));
    expect(modalStore.deleteTag.name).toBe('v1');
  });

  it('stashPop opens stashApply with drop=true', async () => {
    render(App);
    postFromHost('showModal', { modal: 'stashPop', index: 2, message: 'wip' });
    await waitFor(() => expect(modalStore.stashApply.show).toBe(true));
    expect(modalStore.stashApply.drop).toBe(true);
    expect(modalStore.stashApply.index).toBe(2);
  });

  it('stashDrop opens its dedicated modal', async () => {
    const { container } = render(App);
    postFromHost('showModal', { modal: 'stashDrop', index: 1, message: 'WIP debug' });
    await waitFor(() => {
      expect(container.textContent ?? '').toContain('WIP debug');
    });
  });

  it('renameBranch', async () => {
    render(App);
    postFromHost('showModal', { modal: 'renameBranch', branchName: 'old' });
    await waitFor(() => expect(modalStore.renameBranch.show).toBe(true));
    expect(modalStore.renameBranch.oldName).toBe('old');
  });

  it('createTag with HEAD startpoint', async () => {
    render(App);
    postFromHost('showModal', { modal: 'createTag' });
    await waitFor(() => expect(modalStore.createTag.show).toBe(true));
    expect(modalStore.createTag.ref).toBe('HEAD');
  });

  it('stashSave', async () => {
    render(App);
    postFromHost('showModal', { modal: 'stashSave' });
    await waitFor(() => expect(modalStore.stashSave.show).toBe(true));
  });

  it('checkoutRemote', async () => {
    render(App);
    postFromHost('showModal', { modal: 'checkoutRemote', remoteName: 'origin/feat', localName: 'feat' });
    await waitFor(() => expect(modalStore.checkoutRemote.show).toBe(true));
  });

  it('deleteRemoteTag opens the local-state modal', async () => {
    const { container } = render(App);
    postFromHost('showModal', { modal: 'deleteRemoteTag', tagName: 'v9' });
    await waitFor(() => {
      expect(container.textContent ?? '').toContain('v9');
    });
  });

  it('deleteRemoteBranch', async () => {
    render(App);
    postFromHost('showModal', { modal: 'deleteRemoteBranch', remote: 'origin', name: 'feat' });
    await waitFor(() => expect(modalStore.deleteRemoteBranch.show).toBe(true));
  });

  it('removeWorktree', async () => {
    render(App);
    postFromHost('showModal', { modal: 'removeWorktree', path: '/wt', branch: 'feat' });
    await waitFor(() => expect(modalStore.removeWorktree.show).toBe(true));
  });

  it('addWorktree opens the local-state modal', async () => {
    render(App);
    postFromHost('showModal', { modal: 'addWorktree', defaultPath: '/wt/new' });
    // Its own field: the search box is an input that is always there.
    await waitFor(() => {
      expect(document.querySelector<HTMLInputElement>('.modal #wt-location')?.value).toContain('/wt/new');
    });
  });

  it('fetch via showModal opens the fetch modal when there are remotes to choose from', async () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }, { name: 'fork', fetchUrl: '', pushUrl: '' }];
    render(App);
    postFromHost('showModal', { modal: 'fetch' });
    await waitFor(() => expect(modalStore.fetch.show).toBe(true));
  });

  it('pull via showModal', async () => {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h', upstream: 'origin/main' },
    ];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    render(App);
    postFromHost('showModal', { modal: 'pull' });
    await waitFor(() => expect(modalStore.pull.show).toBe(true));
  });

  it('push via showModal', async () => {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h', upstream: 'origin/main' },
    ];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    render(App);
    postFromHost('showModal', { modal: 'push' });
    await waitFor(() => expect(modalStore.push.show).toBe(true));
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

  it('DeleteTagModal — onDelete posts deleteTag', async () => {
    render(App);
    modalStore.openDeleteTag('v1.0');
    await waitFor(() => expect(document.querySelector('.modal .danger-btn')).not.toBeNull());
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal .danger-btn')!);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'deleteTag'
    )).toBe(true);
    expect(modalStore.deleteTag.show).toBe(false);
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

  it('StashApplyModal — onApply posts stashApply', async () => {
    render(App);
    modalStore.openStashApply(2, 'wip', false);
    await waitUntil(() => document.querySelector('.modal button.primary'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'stashApply'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { index: number; drop: boolean } }).payload).toEqual({ index: 2, drop: false });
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

  it('MergeBranchModal — onMerge posts merge with branch', async () => {
    render(App);
    modalStore.openMerge('feat', 'main');
    await waitUntil(() => document.querySelector('.modal button.primary'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'merge'
    );
    expect((req!.data as { payload: { branch: string } }).payload.branch).toBe('feat');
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

  it('StashSaveModal — onSave posts stashSave', async () => {
    render(App);
    modalStore.openStashSave();
    await waitUntil(() => document.querySelector('.modal button.primary'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'stashSave'
    )).toBe(true);
  });

  it('CheckoutRemoteModal — onCheckout posts createBranch with checkout=true', async () => {
    commonBranchState();
    render(App);
    modalStore.openCheckoutRemote('origin/feat', 'feat');
    await waitUntil(() => document.querySelector('.modal button.primary'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'createBranch'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { checkout: boolean; startPoint: string } }).payload).toMatchObject({ startPoint: 'origin/feat', checkout: true });
  });

  it('SetUpstreamModal — onSet posts setUpstream', async () => {
    commonBranchState();
    render(App);
    modalStore.openSetUpstream('main', 'origin/main');
    await waitUntil(() => document.querySelector('.modal button.primary'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'setUpstream'
    );
    expect(req).toBeDefined();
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

  it('PushTagModal — onPush posts pushTag', async () => {
    commonBranchState();
    render(App);
    modalStore.openPushTag('v1.0', 'origin');
    await waitUntil(() => document.querySelector('.modal button.primary'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'pushTag'
    )).toBe(true);
  });

  it('PushTagModal without a tag posts pushAllTags to the chosen remote', async () => {
    commonBranchState();
    render(App);
    modalStore.openPushTag(null, 'origin');
    await waitUntil(() => document.querySelector('.modal button.primary'));
    expect(document.querySelector('.modal')!.textContent).toContain('All tags');
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const posted = globalThis.__postedMessages.map(m => m.data as { type?: string });
    expect(posted).toContainEqual({ type: 'pushAllTags', payload: { remote: 'origin' } });
    expect(posted.some(m => m.type === 'pushTag')).toBe(false);
  });

  it('FlowInitModal — onInit posts flowInit', async () => {
    render(App);
    modalStore.openFlowInit();
    await waitUntil(() => document.querySelector('.modal button.primary'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'flowInit'
    )).toBe(true);
  });

  it('FlowStartModal — onStart posts flowAction with action=start', async () => {
    render(App);
    // FlowStart requires flowConfig — seed via flowStatus message
    postFromHost('flowStatus', {
      installed: true, initialized: true,
      config: {
        productionBranch: 'main', developBranch: 'develop',
        featurePrefix: 'feature/', releasePrefix: 'release/',
        hotfixPrefix: 'hotfix/', versionTagPrefix: 'v',
      },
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

  it('FlowFinishModal — onFinish strips prefix and posts flowAction with action=finish', async () => {
    render(App);
    postFromHost('flowStatus', {
      installed: true, initialized: true,
      config: {
        productionBranch: 'main', developBranch: 'develop',
        featurePrefix: 'feature/', releasePrefix: 'release/',
        hotfixPrefix: 'hotfix/', versionTagPrefix: 'v',
      },
    });
    modalStore.openFlowFinish('feature', 'feature/login');
    await waitUntil(() => document.querySelector('.modal button.danger-btn'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.danger-btn')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'flowAction'
    );
    expect((req!.data as { payload: { flowType: string; action: string; name: string } }).payload).toEqual({
      flowType: 'feature', action: 'finish', name: 'login',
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

  it('DeleteRemoteTagModal — onDelete posts deleteRemoteTag', async () => {
    render(App);
    postFromHost('showModal', { modal: 'deleteRemoteTag', tagName: 'v9' });
    await waitUntil(() => document.querySelector('.modal .danger-btn'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal .danger-btn')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'deleteRemoteTag'
    );
    expect((req!.data as { payload: { name: string } }).payload.name).toBe('v9');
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

  it('DeleteRemoteBranchModal — onDelete posts deleteRemoteBranch', async () => {
    render(App);
    modalStore.openDeleteRemoteBranch('origin', 'feat');
    await waitUntil(() => document.querySelector('.modal .danger-btn'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal .danger-btn')!);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'deleteRemoteBranch'
    )).toBe(true);
  });

  it('RemoveWorktreeModal — onRemove posts worktreeRemove', async () => {
    render(App);
    modalStore.openRemoveWorktree('/wt', 'feat');
    await waitUntil(() => document.querySelector('.modal .danger-btn'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal .danger-btn')!);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'worktreeRemove'
    )).toBe(true);
  });

  it('StashDropModal — onDrop posts stashDrop', async () => {
    render(App);
    postFromHost('showModal', { modal: 'stashDrop', index: 1, message: 'wip' });
    await waitUntil(() => document.querySelector('.modal .danger-btn'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal .danger-btn')!);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'stashDrop'
    )).toBe(true);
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

  it('Fetch modal X button closes without posting fetch', async () => {
    commonRemotes();
    render(App);
    modalStore.openFetch('origin');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.fetch.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'fetch'
    )).toBe(false);
  });

  it('Pull modal X button closes without posting pull', async () => {
    commonRemotes();
    render(App);
    modalStore.openPull();
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.pull.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'pull'
    )).toBe(false);
  });

  it('Push modal X button closes without posting push', async () => {
    commonRemotes();
    render(App);
    modalStore.openPush('origin');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.push.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'push'
    )).toBe(false);
  });

  it('Merge modal X button closes without posting merge', async () => {
    render(App);
    modalStore.openMerge('feat', 'main');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.merge.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'merge'
    )).toBe(false);
  });

  it('CreateBranch modal X button closes without posting createBranch', async () => {
    render(App);
    modalStore.openCreateBranch('HEAD');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.createBranch.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'createBranch'
    )).toBe(false);
  });

  it('CreateTag modal X button closes without posting createTag', async () => {
    commonRemotes();
    render(App);
    modalStore.openCreateTag('HEAD');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.createTag.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'createTag'
    )).toBe(false);
  });

  it('StashSave modal X button closes without posting stashSave', async () => {
    render(App);
    modalStore.openStashSave();
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.stashSave.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'stashSave'
    )).toBe(false);
  });

  it('StashApply modal X button closes without posting stashApply', async () => {
    render(App);
    modalStore.openStashApply(0, 'wip', false);
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.stashApply.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'stashApply'
    )).toBe(false);
  });

  it('RenameBranch modal X button closes without posting renameBranch', async () => {
    render(App);
    modalStore.openRenameBranch('old');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.renameBranch.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'renameBranch'
    )).toBe(false);
  });

  it('CheckoutRemote modal X button closes without posting createBranch', async () => {
    commonRemotes();
    render(App);
    modalStore.openCheckoutRemote('origin/feat', 'feat');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.checkoutRemote.show).toBe(false);
  });

  it('SetUpstream modal X button closes without posting setUpstream', async () => {
    commonRemotes();
    render(App);
    modalStore.openSetUpstream('main', 'origin/main');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.setUpstream.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'setUpstream'
    )).toBe(false);
  });

  it('PushTag modal X button closes without posting pushTag', async () => {
    commonRemotes();
    render(App);
    modalStore.openPushTag('v1.0', 'origin');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.pushTag.show).toBe(false);
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'pushTag'
    )).toBe(false);
  });

  it('DeleteRemoteBranch modal X closes without posting', async () => {
    render(App);
    modalStore.openDeleteRemoteBranch('origin', 'feat');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.deleteRemoteBranch.show).toBe(false);
    expect(globalThis.__postedMessages).toEqual([]);
  });

  it('RemoveWorktree modal X closes without posting', async () => {
    render(App);
    modalStore.openRemoveWorktree('/wt', 'feat');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.removeWorktree.show).toBe(false);
    expect(globalThis.__postedMessages).toEqual([]);
  });

  it('FlowInit modal X closes without posting', async () => {
    render(App);
    modalStore.openFlowInit();
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.flowInit.show).toBe(false);
    expect(globalThis.__postedMessages).toEqual([]);
  });

  it('FlowStart modal X closes without posting', async () => {
    render(App);
    postFromHost('flowStatus', {
      installed: true, initialized: true,
      config: {
        productionBranch: 'main', developBranch: 'develop',
        featurePrefix: 'feature/', releasePrefix: 'release/',
        hotfixPrefix: 'hotfix/', versionTagPrefix: 'v',
      },
    });
    modalStore.openFlowStart('feature');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.flowStart.show).toBe(false);
    expect(globalThis.__postedMessages).toEqual([]);
  });

  it('FlowFinish modal X closes without posting', async () => {
    render(App);
    postFromHost('flowStatus', {
      installed: true, initialized: true,
      config: {
        productionBranch: 'main', developBranch: 'develop',
        featurePrefix: 'feature/', releasePrefix: 'release/',
        hotfixPrefix: 'hotfix/', versionTagPrefix: 'v',
      },
    });
    modalStore.openFlowFinish('feature', 'feature/login');
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await clickHeaderClose();
    expect(modalStore.flowFinish.show).toBe(false);
    expect(globalThis.__postedMessages).toEqual([]);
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
  function findCreateBranch() {
    return globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'createBranch'
    )?.data as { payload: Record<string, unknown> } | undefined;
  }

  async function submitWithOption(option: 'stash' | 'discard') {
    render(App);
    // dirty=true so the local-changes radios render.
    modalStore.openCheckoutRemote('origin/feat', 'feat', true);
    await waitUntil(() => document.querySelector('.modal button.primary'));
    await fireEvent.click(document.querySelector<HTMLInputElement>(`input[type="radio"][value="${option}"]`)!);
    globalThis.__postedMessages = [];
    // Discarding turns the confirm button into a danger button.
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary, .modal button.danger-btn')!);
  }

  it('stash option posts createBranch with localChanges: stash', async () => {
    await submitWithOption('stash');
    const req = findCreateBranch();
    expect(req).toBeDefined();
    expect(req!.payload).toMatchObject({ checkout: true, localChanges: 'stash' });
  });

  it('discard option posts createBranch with localChanges: discard', async () => {
    await submitWithOption('discard');
    const req = findCreateBranch();
    expect(req).toBeDefined();
    expect(req!.payload).toMatchObject({ checkout: true, localChanges: 'discard' });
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

describe('App — setFileIconTheme', () => {
  it('stores the icon theme and color kind from the extension', async () => {
    const { fileIconStore } = await import('../lib/stores/fileIcons.svelte');
    render(App);
    const theme = { iconUris: { file: 'u/file.svg' }, file: 'file', languageByFileName: {}, languageByExtension: {} };
    postFromHost('setFileIconTheme', { theme, kind: 'light' });
    await waitFor(() => expect(fileIconStore.theme).toEqual(theme));
    expect(fileIconStore.kind).toBe('light');
  });
});

describe('App — setTreeSettings', () => {
  it('stores the tree indent and guide mode', async () => {
    render(App);
    postFromHost('setTreeSettings', { indent: 14, renderIndentGuides: 'always' });
    await waitFor(() => expect(uiStore.treeIndent).toBe(14));
    expect(uiStore.treeIndentGuides).toBe('always');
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
