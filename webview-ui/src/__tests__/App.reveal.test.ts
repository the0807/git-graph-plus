import { NO_DOTS } from '../../../src/git/graph-dots';
import type { ShowHead } from '../../../src/utils/message-bus';
import { rowFlashStore } from '../lib/stores/row-effects.svelte';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { replyToLatest, postFromHost, settle } from './host-reply';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import App from '../App.svelte';
import { commitStore } from '../lib/stores/commits.svelte';
import { branchStore } from '../lib/stores/branches.svelte';
import { fileHistoryStore } from '../lib/stores/file-history.svelte';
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
    uiStore.activeRepo = '/repo';
    branchStore.head = { detached: true, hash: 'bbbbbbb2' };
    postFromHost('logData', { commits: [commitRow('aaaaaaa1')], hasMore: false, currentLimit: 100, hiddenHashes: ['bbbbbbb2'] });
    const btn = await waitFor(() => {
      const b = container.querySelector<HTMLButtonElement>('.current-branch');
      expect(b?.disabled).toBe(false);
      return b!;
    });
    globalThis.__postedMessages = [];
    await fireEvent.click(btn);
    expect(revealHiddenMessages()).toEqual([{ type: 'revealHidden', payload: { hash: 'bbbbbbb2' } }]);
  });

  it('jump to a HEAD that is not loaded asks for it, then goes to it without selecting it', async () => {
    const { container } = render(App);
    uiStore.activeRepo = '/repo';
    branchStore.head = { detached: true, hash: 'bbbbbbb2' };
    postFromHost('logData', { commits: [commitRow('aaaaaaa1')], hasMore: true, currentLimit: 100 });
    const btn = await waitFor(() => {
      const b = container.querySelector<HTMLButtonElement>('.current-branch');
      expect(b?.disabled).toBe(false);
      return b!;
    });
    expect(btn.classList).toContain('away');
    globalThis.__postedMessages = [];
    await fireEvent.click(btn);
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual(
      { type: 'revealCommitInGraph', payload: { hash: 'bbbbbbb2', scrollOnly: true, clearFilters: true } });
    const head = { ...commitRow('bbbbbbb2'), refs: [{ type: 'head' as const, name: 'main' }] };
    postFromHost('logData', { commits: [commitRow('aaaaaaa1'), head], hasMore: false, currentLimit: 200, reveal: { hash: 'bbbbbbb2', scrollOnly: true } });
    await waitFor(() => expect(uiStore.revealRequest?.hash).toBe('bbbbbbb2'));
    expect(uiStore.selectedCommitHash).toBeNull();
  });

  it('jump to a visible HEAD does not ask to unhide anything', async () => {
    const { container } = render(App);
    const head = { ...commitRow('aaaaaaa1'), refs: [{ type: 'head' as const, name: 'main' }] };
    uiStore.activeRepo = '/repo';
    branchStore.head = { detached: true, hash: 'aaaaaaa1' };
    postFromHost('logData', { commits: [head], hasMore: false, currentLimit: 100 });
    const btn = await waitFor(() => {
      const b = container.querySelector<HTMLButtonElement>('.current-branch');
      expect(b?.disabled).toBe(false);
      return b!;
    });
    globalThis.__postedMessages = [];
    await fireEvent.click(btn);
    expect(revealHiddenMessages()).toEqual([]);
  });

  it('goes to HEAD from another view: back to the graph, and to its row there', async () => {
    const { container } = render(App);
    const head = { ...commitRow('aaaaaaa1'), refs: [{ type: 'head' as const, name: 'main' }] };
    uiStore.activeRepo = '/repo';
    branchStore.head = { detached: true, hash: 'aaaaaaa1' };
    postFromHost('logData', { commits: [head], hasMore: false, currentLimit: 100 });
    await waitFor(() => expect(commitStore.headHash).toBe('aaaaaaa1'));
    uiStore.viewMode = 'stats';
    await settle();
    await fireEvent.click(container.querySelector('.current-branch')!);
    expect(uiStore.viewMode).toBe('graph');
    expect(uiStore.revealRequest?.hash).toBe('aaaaaaa1');
    expect(uiStore.selectedCommitHash).toBeNull();
  });

  it('logData with a pinned commit stores the pin, selects the commit, and shows the banner', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [commitRow('aaaaaaa1')], hasMore: false, currentLimit: 100,
      slice: { hash: 'aaaaaaa1' },
    });
    await waitFor(() => {
      expect(uiStore.slice).toEqual({ hash: 'aaaaaaa1' });
      expect(uiStore.selectedCommitHash).toBe('aaaaaaa1');
      expect(container.querySelector('.graph-banner')).not.toBeNull();
    });
    expect(container.querySelector('.graph-banner')!.textContent ?? '').toContain('aaaaaaa');
  });

  it('a later logData without a slice clears the pin', async () => {
    render(App);
    postFromHost('logData', { commits: [], hasMore: false, slice: { hash: 'aaaaaaa1' } });
    await waitFor(() => expect(uiStore.slice).toEqual({ hash: 'aaaaaaa1' }));
    postFromHost('logData', { commits: [], hasMore: false });
    await waitFor(() => expect(uiStore.slice).toBeNull());
  });

  it('a fullRefresh also clears the pin (refreshAll restores the normal graph)', async () => {
    render(App);
    postFromHost('logData', { commits: [], hasMore: false, slice: { hash: 'aaaaaaa1' } });
    await waitFor(() => expect(uiStore.slice).toEqual({ hash: 'aaaaaaa1' }));
    postFromHost('fullRefresh', {
      logData: { commits: [], hasMore: false, currentLimit: 50 },
      branchData: { branches: [], tags: [], remotes: [], stashes: [], worktrees: [], head: { detached: false, hash: '' } },
    });
    await waitFor(() => expect(uiStore.slice).toBeNull());
  });

  it('Clear dismisses the banner and posts getLog to restore the normal graph', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [], hasMore: false, currentLimit: 100, slice: { hash: 'aaaaaaa1' },
    });
    await waitFor(() => expect(container.querySelector('.graph-banner')).not.toBeNull());

    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.graph-banner .banner-btn')!);

    expect(uiStore.slice).toBeNull();
    await waitFor(() => {
      expect(globalThis.__postedMessages.some(
        m => (m.data as { type?: string }).type === 'getLog'
      )).toBe(true);
    });
  });
});

describe("App - a file's history", () => {
  const history = { hashes: ['bbbbbbb2', 'ccccccc3', 'ddddddd4'], paths: { bbbbbbb2: 'src/a.ts', ccccccc3: 'src/a.ts', ddddddd4: 'src/old.ts' }, truncated: false };
  const posted = (type: string) => globalThis.__postedMessages.map(m => m.data as { type: string; payload: { hash: string } }).filter(m => m.type === type);
  const button = (container: HTMLElement, label: string) => container.querySelector<HTMLButtonElement>(`.graph-banner [aria-label="${label}"]`)!;
  async function open() {
    const { container } = render(App);
    postFromHost('logData', { commits: ['aaaaaaa1', 'bbbbbbb2', 'ccccccc3'].map(h => makeCommit(h)), hasMore: true, currentLimit: 3 });
    fileHistoryStore.open('src/a.ts');
    await waitFor(() => expect(container.querySelector('.graph-banner .spinner')).not.toBeNull());
    replyToLatest('getFileHistory', 'fileHistoryData', history);
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('bbbbbbb2'));
    return container;
  }
  const count = (container: HTMLElement) => container.querySelector('.history-count')?.textContent?.trim();

  it('is marked in the graph, and stepped through beyond the loaded commits', async () => {
    const container = await open();
    expect(container.querySelector('.graph-banner')!.textContent).toMatch(/File History\s*src\/a\.ts/);
    expect(container.querySelectorAll('.commit-row')).toHaveLength(3);
    expect(count(container)).toBe('1/3');
    expect(button(container, 'Newer Commit').disabled).toBe(true);
    const older = button(container, 'Older Commit');
    await fireEvent.click(older);
    expect(uiStore.selectedCommitHash).toBe('ccccccc3');
    // From another commit it goes on from the last one of the history.
    uiStore.selectCommit('aaaaaaa1');
    await waitFor(() => expect(count(container)).toBe('3'));
    await fireEvent.click(older);
    expect(uiStore.selectedCommitHash).toBe('ccccccc3');
    await waitFor(() => expect(count(container)).toBe('2/3'));
    await fireEvent.click(older);
    expect(posted('revealCommitInGraph').map(m => m.payload.hash)).toEqual(['ddddddd4']);
    await fireEvent.click(container.querySelector('.graph-banner .banner-clear')!);
    expect(fileHistoryStore.matched).toBeNull();
  });

  it('starts at the commit it was opened from, and is read again after a change', async () => {
    render(App);
    postFromHost('logData', { commits: [makeCommit('bbbbbbb2'), makeCommit('ccccccc3')], hasMore: false });
    uiStore.selectCommit('ccccccc3');
    fileHistoryStore.open('src/a.ts', 'ccccccc3');
    replyToLatest('getFileHistory', 'fileHistoryData', history);
    await waitFor(() => expect(fileHistoryStore.index).toBe(1));
    expect(uiStore.selectedCommitHash).toBe('ccccccc3');
    fileHistoryStore.refresh();
    expect(posted('getFileHistory')).toHaveLength(2);
    replyToLatest('getFileHistory', 'fileHistoryData', { ...history, hashes: ['eeeeeee5', ...history.hashes] });
    await waitFor(() => expect(fileHistoryStore.index).toBe(2));
  });

  it('ends when it fails', async () => {
    render(App);
    fileHistoryStore.open('src/a.ts');
    replyToLatest('getFileHistory', 'fileHistoryData', { hashes: [], paths: {}, truncated: false, failed: true });
    await waitFor(() => expect(fileHistoryStore.path).toBeNull());
  });
});

describe('App - searching beyond the loaded commits', () => {
  it('goes to a result that is not loaded, and on from there', async () => {
    const { container } = render(App);
    const reveals = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload: { hash: string } }).filter(m => m.type === 'revealCommitInGraph').map(m => m.payload.hash);
    postFromHost('logData', { commits: [makeCommit('aaaaaaa1')], hasMore: true, currentLimit: 1 });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'fix' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    replyToLatest('searchHistory', 'historyMatches', { hashes: ['bbbbbbb2', 'aaaaaaa1', 'ccccccc3'], truncated: false });
    // Enter was pressed already: it goes to the first, the one that is loaded.
    await waitFor(() => expect(container.querySelector('.commit-row.search-current')).not.toBeNull());
    expect(reveals()).toEqual([]);
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(reveals()).toEqual(['bbbbbbb2']);
    postFromHost('logData', { commits: [makeCommit('bbbbbbb2'), makeCommit('ccccccc3')], hasMore: false, slice: { hash: 'bbbbbbb2' } });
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
    await fireEvent.input(input, { target: { value: 'fix' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    replyToLatest('searchHistory', 'historyMatches', { hashes: ['bbbbbbb2'], truncated: false });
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
      paths: [], links: [], dots: NO_DOTS, commitLeftMargin: [], hasMore: false, currentLimit: 50,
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
      paths: [], links: [], dots: NO_DOTS, commitLeftMargin: [], hasMore: false, currentLimit: 50,
      slice: { hash: 'aaaaaaa1' },
    });
    await waitFor(() => expect(uiStore.selectedCommitHash).toBe('aaaaaaa1'));
    await waitFor(() => expect(container.querySelectorAll('.commit-row').length).toBeGreaterThan(0));
    expect(container.querySelector('.commit-row.search-current')).toBeNull();
  });
});

// A checkout shows its new HEAD ahead of the refresh.
describe('App - headMoved', () => {
  const current = { name: 'topic', current: true, ahead: 0, behind: 0, hash: 'b' };
  const post = () => postFromHost('headMoved', {
    logData: { commits: [makeCommit('bbbbbbb1', { refs: [{ type: 'head', name: 'topic' }] })], hasMore: false, currentLimit: 50 },
    branches: [current], head: { detached: false, hash: 'bbbbbbb1' },
  });

  it('moves HEAD in the graph and the toolbar', async () => {
    render(App);
    postFromHost('logData', { commits: [makeCommit('aaaaaaa1')], hasMore: false, currentLimit: 50 });
    await waitFor(() => expect(commitStore.commits).toHaveLength(1));
    post();
    await waitFor(() => expect(commitStore.headHash).toBe('bbbbbbb1'));
    expect(branchStore.currentBranch?.name).toBe('topic');
  });

  it('leaves the history of one commit on screen', async () => {
    render(App);
    postFromHost('logData', { commits: [makeCommit('aaaaaaa1')], hasMore: false, currentLimit: 50, slice: { hash: 'aaaaaaa1' } });
    await waitFor(() => expect(uiStore.slice).not.toBeNull());
    post();
    await settle();
    expect(uiStore.slice).not.toBeNull();
    expect(commitStore.commits.map(c => c.hash)).toEqual(['aaaaaaa1']);
  });
});

// A rebase or reset asks the refresh to reveal HEAD (showHead on fullRefresh).
describe('App — following HEAD after a rebase or reset', () => {
  const row = (hash: string, head = false) => makeCommit(hash, { refs: head ? [{ type: 'head', name: 'main' }] : [] });
  const branchData = { branches: [], tags: [], remotes: [], stashes: [], worktrees: [], head: { detached: false, hash: '' } };
  function refresh(commits: Commit[], showHead?: ShowHead) {
    postFromHost('fullRefresh', {
      logData: { commits, hasMore: false, currentLimit: 50 },
      branchData,
      ...(showHead ? { showHead } : {}),
    });
  }

  afterEach(() => { vi.restoreAllMocks(); });

  it('moves a selection the rebase rewrote away to the new HEAD and scrolls to it', async () => {
    render(App);
    refresh([row('old00001', true)]);
    await waitFor(() => expect(commitStore.headHash).toBe('old00001'));
    uiStore.selectCommit('old00001');

    refresh([row('new00001', true)], 'scroll');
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

    refresh([row('new00001', true), row('base0001')], 'scroll');
    await waitFor(() => expect(ensureVisible).toHaveBeenCalledWith('new00001', expect.any(Function)));
    expect(uiStore.selectedCommitHash).toBe('base0001');
    expect(uiStore.revealRequest).toBe(reveal);
  });

  it('tints the new HEAD after a merge or a cherry-pick, and stays where it is', async () => {
    render(App);
    refresh([row('head0001', true)]);
    await waitFor(() => expect(commitStore.headHash).toBe('head0001'));
    const ensureVisible = vi.spyOn(commitStore, 'ensureVisible');

    refresh([row('new00001', true), row('head0001')], 'tint');
    await waitFor(() => expect(rowFlashStore.hashes.has('new00001')).toBe(true));
    expect(ensureVisible).not.toHaveBeenCalled();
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
