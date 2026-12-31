import { describe, it, expect, beforeEach, vi } from 'vitest';
import { postFromHost } from './host-reply';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import App from '../App.svelte';
import { tick } from 'svelte';
import { i18n, t } from '../lib/i18n/index.svelte';
import { commitStore } from '../lib/stores/commits.svelte';
import { branchStore } from '../lib/stores/branches.svelte';
import { graphViewStore } from '../lib/stores/graph-view';
import { uiStore } from '../lib/stores/ui.svelte';
import { modalStore } from '../lib/stores/modals.svelte';
import { graphColorsStore } from '../lib/stores/graph-colors.svelte';
import { DEFAULT_GRAPH_COLORS } from '../lib/utils/graph-color';
import { waitUntil } from './wait-until';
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
    expect(container.querySelector('.conflict-banner .status-bar-actions')).toBeNull();
    expect(container.querySelector('.conflict-mark-resolved')).not.toBeNull();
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
      .toContain(t('sequence.pause.title', { operation: t('conflict.op.cherryPick') })));
  });

  it('a bisect state hides the search bar (replaced by banner)', async () => {
    const { container } = render(App);
    // SearchBar is visible by default
    await waitFor(() => expect(container.querySelector('.search-input')).not.toBeNull());
    postFromHost('bisectState', { state: { phase: 'found', culprit: 'abcdef1', subject: 'x' } });
    // While it slides away it is there, but inert.
    await waitFor(() => {
      expect(container.querySelector('.search-bar:not([inert])')).toBeNull();
    });
  });
});

describe('App — keyboard shortcuts', () => {
  it('Ctrl+1 to 4 switch between the views in the order of their tabs', async () => {
    const { container } = render(App);
    expect([...container.querySelectorAll('.view-tab')].map(tab => tab.textContent!.trim())).toEqual(['Graph', 'Pipelines', 'Reflog', 'Stats']);
    for (const [key, view] of [['2', 'pipelines'], ['3', 'log'], ['4', 'stats'], ['1', 'graph']]) {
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

describe('App — view mode rendering', () => {
  it('lets the details rise as they are opened, not when their tab is shown again', async () => {
    commitStore.commits = [makeCommit('h1')];
    const { container } = render(App);
    const rises = () => container.querySelector('.bottom-panel')?.classList.contains('motion-enter');
    await tick();
    uiStore.selectCommit('h1');
    await waitFor(() => expect(rises()).toBe(true));
    uiStore.viewMode = 'stats';
    await waitFor(() => expect(rises()).toBeUndefined());
    uiStore.viewMode = 'graph';
    await waitFor(() => expect(rises()).toBe(false));
    uiStore.selectCommit(null);
    await waitFor(() => expect(rises()).toBeUndefined());
    uiStore.selectCommit('h1');
    await waitFor(() => expect(rises()).toBe(true));
  });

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

  it('moves the graph as a branch gets another upstream, which is not in the log', async () => {
    render(App);
    const refresh = async (upstream?: string) => {
      const branch = { name: 'main', current: true, upstream, ahead: 0, behind: 0, hash: 'h' };
      postFromHost('fullRefresh', {
        logData: { commits: [makeCommit('h')], hasMore: false, currentLimit: 50 },
        branchData: { branches: [branch], tags: [], remotes: [], stashes: [], worktrees: [], head: { detached: false, hash: 'h' } },
      });
      await waitFor(() => { expect(branchStore.currentBranch?.upstream).toBe(upstream); });
    };
    await refresh();
    const morph = vi.spyOn(graphViewStore, 'morph', 'set');
    await refresh('origin/main');
    expect(morph).toHaveBeenCalledWith(true);
    // The same again is no change.
    morph.mockClear();
    await refresh('origin/main');
    await waitFor(() => { expect(morph).toHaveBeenCalled(); });
    expect(morph).not.toHaveBeenCalledWith(true);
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

describe('App — Toolbar refresh action', () => {
  it('toolbar refresh re-requests log, branches, repos with current filters', async () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    render(App);
    await fireEvent.click(document.querySelector('.toolbar-btn .codicon-menu')!.closest('button')!);
    const refresh = document.querySelector('.more-dropdown .codicon-refresh')!.closest('button');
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
