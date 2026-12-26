import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { replyToLatest, postFromHost, settle } from './host-reply';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import App from '../App.svelte';
import { commitStore } from '../lib/stores/commits.svelte';
import { branchStore } from '../lib/stores/branches.svelte';
import { uiStore } from '../lib/stores/ui.svelte';
import type { Commit } from '../lib/types';
import { makeCommit } from './commit-fixture';

// setup.ts resets every store to its defaults; App's tests start with
// auto-loading off so a render doesn't ask for more history by itself.
beforeEach(() => {
  // On by default; App tests that scroll would otherwise load more.
  uiStore.autoLoadHistory = false;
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

  it('logData with a pinned commit stores the pin, selects the commit, and shows the banner', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [commitRow('aaaaaaa1')], hasMore: false, currentLimit: 100,
      slice: { kind: 'commit', hash: 'aaaaaaa1' },
    });
    await waitFor(() => {
      expect(uiStore.slice).toEqual({ kind: 'commit', hash: 'aaaaaaa1' });
      expect(uiStore.selectedCommitHash).toBe('aaaaaaa1');
      expect(container.querySelector('.pinned-banner')).not.toBeNull();
    });
    expect(container.querySelector('.pinned-banner')!.textContent ?? '').toContain('aaaaaaa');
  });

  it('a later logData without a slice clears the pin', async () => {
    render(App);
    postFromHost('logData', { commits: [], hasMore: false, slice: { kind: 'commit', hash: 'aaaaaaa1' } });
    await waitFor(() => expect(uiStore.slice).toEqual({ kind: 'commit', hash: 'aaaaaaa1' }));
    postFromHost('logData', { commits: [], hasMore: false });
    await waitFor(() => expect(uiStore.slice).toBeNull());
  });

  it('a fullRefresh also clears the pin (refreshAll restores the normal graph)', async () => {
    render(App);
    postFromHost('logData', { commits: [], hasMore: false, slice: { kind: 'commit', hash: 'aaaaaaa1' } });
    await waitFor(() => expect(uiStore.slice).toEqual({ kind: 'commit', hash: 'aaaaaaa1' }));
    postFromHost('fullRefresh', {
      logData: { commits: [], hasMore: false, currentLimit: 50 },
      branchData: { branches: [], tags: [], remotes: [], stashes: [], worktrees: [], head: { detached: false, hash: '' } },
    });
    await waitFor(() => expect(uiStore.slice).toBeNull());
  });

  it('Clear dismisses the banner and posts getLog to restore the normal graph', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [], hasMore: false, currentLimit: 100, slice: { kind: 'commit', hash: 'aaaaaaa1' },
    });
    await waitFor(() => expect(container.querySelector('.pinned-banner')).not.toBeNull());

    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.pinned-banner .banner-btn')!);

    expect(uiStore.slice).toBeNull();
    await waitFor(() => {
      expect(globalThis.__postedMessages.some(
        m => (m.data as { type?: string }).type === 'getLog'
      )).toBe(true);
    });
  });
});

describe("App - a file's history", () => {
  const slice = { kind: 'file' as const, path: 'src/a.ts', truncated: false, paths: { aaaaaaa1: 'src/a.ts' }, onHead: ['aaaaaaa1'] };
  const banner = (container: HTMLElement) => container.querySelector('.pinned-text')?.textContent;

  it('is shown with what it is, at the latest commit', async () => {
    const { container } = render(App);
    postFromHost('logData', { commits: [makeCommit('aaaaaaa1'), makeCommit('bbbbbbb2')], hasMore: false, slice });
    await waitFor(() => expect(banner(container)).toBe('History of src/a.ts (2 commits)'));
    expect(uiStore.selectedCommitHash).toBe('aaaaaaa1');
    // The host tells which are on the current branch: the lines between are missing.
    expect([...container.querySelectorAll('.commit-row')].map(r => r.classList.contains('other-branch'))).toEqual([false, true]);
    postFromHost('logData', { commits: [makeCommit('aaaaaaa1')], hasMore: false, slice: { ...slice, truncated: true } });
    await waitFor(() => expect(banner(container)).toBe('History of src/a.ts (newest 1 commits)'));
  });

  it('ends its loading when it fails', () => {
    render(App);
    commitStore.setLoading(true);
    postFromHost('error', { message: 'x', source: 'getFileHistory' });
    expect(commitStore.loading).toBe(false);
  });

  it('leads to a commit in the graph once that is loaded again', async () => {
    const { container } = render(App);
    postFromHost('logData', { commits: [makeCommit('aaaaaaa1')], hasMore: false, slice });
    await waitFor(() => expect(container.querySelector('.commit-row')).not.toBeNull());
    uiStore.selectCommit(null);
    await fireEvent.contextMenu(container.querySelector('.commit-row')!);
    globalThis.__postedMessages = [];
    await fireEvent.click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(b => b.textContent?.trim() === 'Show in Graph')!);
    expect(globalThis.__postedMessages.map(m => (m.data as { type: string }).type)).toContain('getLog');
    postFromHost('logData', { commits: [makeCommit('ccccccc3'), makeCommit('aaaaaaa1')], hasMore: false });
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('aaaaaaa1'));
    expect(uiStore.slice).toBeNull();
  });
});

describe('App - searching beyond the loaded commits', () => {
  it('goes to a result that is not loaded, and on from there', async () => {
    const { container } = render(App);
    const reveals = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload: { hash: string } }).filter(m => m.type === 'revealCommitInGraph').map(m => m.payload.hash);
    postFromHost('logData', { commits: [makeCommit('aaaaaaa1')], hasMore: true, currentLimit: 1 });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'src/x.ts' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    replyToLatest('searchHistory', 'historyMatches', { hashes: ['bbbbbbb2', 'aaaaaaa1', 'ccccccc3'], truncated: false, pathsSkipped: false });
    // Enter was pressed already: it goes to the first, the one that is loaded.
    await waitFor(() => expect(container.querySelector('.commit-row.search-current')).not.toBeNull());
    expect(reveals()).toEqual([]);
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(reveals()).toEqual(['bbbbbbb2']);
    postFromHost('logData', { commits: [makeCommit('bbbbbbb2'), makeCommit('ccccccc3')], hasMore: false, slice: { kind: 'commit', hash: 'bbbbbbb2' } });
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('bbbbbbb2'));
    expect(container.querySelector('.search-count')!.textContent!.trim()).toBe('2/3');
    // The next one is in the part shown now; the one after is back in the graph.
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(reveals()).toEqual(['bbbbbbb2']);
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(reveals()).toEqual(['bbbbbbb2', 'aaaaaaa1']);
  });
});

describe('App — a search result further down the history', () => {
  it('is scrolled to once the graph is loaded up to it, without being selected or searched for again', async () => {
    const { container } = render(App);
    const searches = () => globalThis.__postedMessages.filter(m => (m.data as { type: string }).type === 'searchHistory').length;
    postFromHost('logData', { commits: [makeCommit('aaaaaaa1')], hasMore: true, currentLimit: 1 });
    await settle();
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'src/x.ts' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    replyToLatest('searchHistory', 'historyMatches', { hashes: ['bbbbbbb2'], truncated: false, pathsSkipped: false });
    await waitFor(() => expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual(
      { type: 'revealCommitInGraph', payload: { hash: 'bbbbbbb2', scrollOnly: true } }));
    const before = searches();
    postFromHost('logData', {
      commits: [makeCommit('aaaaaaa1'), makeCommit('bbbbbbb2')], hasMore: false, currentLimit: 52, reveal: { hash: 'bbbbbbb2', scrollOnly: true },
    });
    await waitFor(() => expect(uiStore.revealRequest?.hash).toBe('bbbbbbb2'));
    await waitFor(() => expect(container.querySelector('.commit-row.search-current')).not.toBeNull());
    expect(uiStore.slice).toBeNull();
    expect(uiStore.selectedCommitHash).toBeNull();
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(searches()).toBe(before);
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
      slice: { kind: 'commit', hash: 'aaaaaaa1' },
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
