import { NO_DOTS } from '../../../src/git/graph-dots';
import { describe, it, expect, beforeEach } from 'vitest';
import { LogSender } from '../../../src/utils/log-transfer';
import { postFromHost } from './host-reply';
import { render, fireEvent } from '@testing-library/svelte';
import App from '../App.svelte';
import { tick } from 'svelte';
import { uiStore } from '../lib/stores/ui.svelte';
import { nextWindow } from '../lib/utils/auto-load';
import { waitUntil } from './wait-until';
import { makeCommit } from './commit-fixture';

// setup.ts resets every store to its defaults; App's tests start with
// auto-loading off so a render doesn't ask for more history by itself.
beforeEach(() => {
  // On by default; App tests that scroll would otherwise load more.
  uiStore.autoLoadHistory = false;
});

describe('App — a log that got lost', () => {
  it('asks once for the whole log when one follows from a log that never came', async () => {
    const { container } = render(App);
    const host = new LogSender();
    const deliver = (...hashes: string[]) => {
      const data = host.pack({ type: 'logData', payload: { commits: hashes.map(h => makeCommit(h)), hasMore: false } });
      return () => window.dispatchEvent(new MessageEvent('message', { data }));
    };
    const asked = () => globalThis.__postedMessages.filter(m => (m.data as { type?: string }).type === 'resendLog').length;
    const rows = () => container.querySelectorAll('.commit-row').length;
    deliver('a')();
    await waitUntil(() => rows() === 1);
    deliver('b', 'a');
    deliver('c', 'b', 'a')();
    deliver('d', 'c', 'b', 'a')();
    await tick();
    expect([asked(), rows()]).toEqual([1, 1]);
    host.reset();
    deliver('d', 'c', 'b', 'a')();
    await waitUntil(() => rows() === 4);
    deliver('gone');
    deliver('a')();
    expect(asked()).toBe(2);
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
      limit: nextWindow(100), branches: ['feature'], remoteFilter: ['origin'],
    });
  });
});

describe('App — search result highlighting', () => {
  const commitRow = (hash: string, subject: string) => makeCommit(hash, { subject });

  it('highlights matched rows and navigates to the first match on search', async () => {
    const { container } = render(App);
    postFromHost('logData', {
      commits: [commitRow('aaaaaaa1', 'findme please'), commitRow('bbbbbbb2', 'unrelated')],
      links: [], dots: NO_DOTS, commitLeftMargin: [], hasMore: false, currentLimit: 50,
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
      links: [], dots: NO_DOTS, commitLeftMargin: [], hasMore: false, currentLimit: 50,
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
