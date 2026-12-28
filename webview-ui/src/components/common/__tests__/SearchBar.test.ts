import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import SearchBar from '../SearchBar.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { replyToLatest } from '../../../__tests__/host-reply';
import type { Commit, BranchInfo } from '../../../lib/types';
import * as commitSearch from '../../../lib/commit-search';

// The real builder, watched: haystacks are built only when a search needs them.
vi.mock('../../../lib/commit-search', async (orig) => {
  const actual = await orig<typeof import('../../../lib/commit-search')>();
  return { ...actual, buildSearchHaystacks: vi.fn(actual.buildSearchHaystacks) };
});

function commit(over: Partial<Commit>): Commit {
  return {
    hash: 'h',
    abbreviatedHash: 'h',
    author: { name: 'A', email: 'a@x.com', date: '' },
    committer: { name: 'A', email: 'a@x.com', date: '' },
    subject: 'subject',
    body: '',
    parents: [],
    refs: [],
    ...over,
  };
}

function setCommits(commits: Commit[]) {
  commitStore.commits = commits;
}

const baseProps = {
  onResults: vi.fn(),
  onNavigate: vi.fn(),
};

beforeEach(() => {
  setCommits([]);
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); });

describe('SearchBar — basic search', () => {
  it('typing then waiting 150ms triggers a search (debounce)', async () => {
    setCommits([
      commit({ hash: 'h1', subject: 'fix login bug' }),
      commit({ hash: 'h2', subject: 'add feature' }),
    ]);
    const onResults = vi.fn();
    const onNavigate = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onResults, onNavigate });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'login' } });
    vi.advanceTimersByTime(150);
    expect(onResults).toHaveBeenCalled();
    const matched = onResults.mock.calls.at(-1)![0] as Set<string>;
    expect(matched.has('h1')).toBe(true);
    expect(matched.has('h2')).toBe(false);
    expect(onNavigate).toHaveBeenCalledWith('h1');
  });

  it('clearing the input passes null to onResults', async () => {
    setCommits([commit({ hash: 'h1', subject: 'fix' })]);
    const onResults = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onResults });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'fix' } });
    vi.advanceTimersByTime(150);
    onResults.mockClear();
    await fireEvent.input(input, { target: { value: '' } });
    expect(onResults).toHaveBeenLastCalledWith(null);
  });

  it('no-match search passes an empty Set, not null', async () => {
    setCommits([commit({ hash: 'h1', subject: 'fix' })]);
    const onResults = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onResults });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'no match here' } });
    vi.advanceTimersByTime(150);
    const matched = onResults.mock.calls.at(-1)![0] as Set<string>;
    expect(matched).toBeInstanceOf(Set);
    expect(matched.size).toBe(0);
  });

  it('matches on author name, email, hash, and refs', async () => {
    setCommits([
      commit({ hash: 'aaa111', author: { name: 'Carol', email: 'c@x.com', date: '' }, subject: 's' }),
      commit({ hash: 'bbb222', subject: 's', refs: [{ type: 'branch', name: 'feature/login' }] }),
      commit({ hash: 'ccc333', subject: 's', refs: [{ type: 'remote-branch', name: 'main', remote: 'origin' }] }),
    ]);
    const onResults = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onResults });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;

    await fireEvent.input(input, { target: { value: 'Carol' } });
    vi.advanceTimersByTime(150);
    expect((onResults.mock.calls.at(-1)![0] as Set<string>).has('aaa111')).toBe(true);

    await fireEvent.input(input, { target: { value: 'feature/login' } });
    vi.advanceTimersByTime(150);
    expect((onResults.mock.calls.at(-1)![0] as Set<string>).has('bbb222')).toBe(true);

    await fireEvent.input(input, { target: { value: 'origin/main' } });
    vi.advanceTimersByTime(150);
    expect((onResults.mock.calls.at(-1)![0] as Set<string>).has('ccc333')).toBe(true);
  });
});

describe('SearchBar — reloaded commits', () => {
  // The results were computed once, so after a refresh or Load more the count
  // went stale and newly loaded matches were never found.
  it('searches the new commits again, without jumping to a result', async () => {
    setCommits([commit({ hash: 'h1', subject: 'fix a' }), commit({ hash: 'h2', subject: 'other' })]);
    const onResults = vi.fn();
    const onNavigate = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onResults, onNavigate });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'fix' } });
    vi.advanceTimersByTime(150);
    onNavigate.mockClear();

    setCommits([commit({ hash: 'h1', subject: 'fix a' }), commit({ hash: 'h2', subject: 'other' }), commit({ hash: 'h3', subject: 'fix b' })]);
    flushSync();

    const [matched, options] = onResults.mock.calls.at(-1)!;
    expect([...(matched as Set<string>)]).toEqual(['h1', 'h3']);
    expect(options).toEqual({ keepNavigation: true });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(container.querySelector('.count-total')!.textContent).toBe('2');
    expect(container.querySelector('.count-current')!.textContent).toBe('1');
  });

  it('leaves the results alone when no search is shown', () => {
    const onResults = vi.fn();
    render(SearchBar, { ...baseProps, onResults });
    setCommits([commit({ hash: 'h1', subject: 'fix' })]);
    flushSync();
    expect(onResults).not.toHaveBeenCalled();
  });
});

describe('SearchBar - the rest of the history', () => {
  const asked = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload: { query: string } }).filter(m => m.type === 'searchHistory').map(m => m.payload.query);
  const answer = async (hashes: string[], more: { truncated?: boolean; failed?: boolean } = {}) => {
    replyToLatest('searchHistory', 'historyMatches', { hashes, truncated: false, ...more });
    await vi.advanceTimersByTimeAsync(0);
    flushSync();
  };
  const type = async (container: HTMLElement, value: string) => {
    await fireEvent.input(container.querySelector<HTMLInputElement>('.search-input')!, { target: { value } });
    await vi.advanceTimersByTimeAsync(150);
    flushSync();
  };
  const count = (container: HTMLElement) => container.querySelector('.search-count')!.textContent!.trim();

  it('joins the results in graph order, those not loaded last, without leaving the current one', async () => {
    setCommits([commit({ hash: 'h1' }), commit({ hash: 'h2', subject: 'fix' }), commit({ hash: 'h3' })]);
    const onResults = vi.fn();
    const onNavigate = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onResults, onNavigate });
    await type(container, 'fix');
    expect(asked()).toEqual([]);
    await vi.advanceTimersByTimeAsync(350);
    expect(asked()).toEqual(['fix']);
    expect(container.querySelector('.history-spinner')).not.toBeNull();
    // The host knows h1's body; old is outside the loaded commits.
    await answer(['old', 'h2', 'h1'], { truncated: true });
    expect([...(onResults.mock.calls.at(-1)![0] as Set<string>)]).toEqual(['h1', 'h2', 'old']);
    expect(count(container)).toBe('2/3+');
    expect(onNavigate.mock.calls).toEqual([['h2']]);
    expect(container.querySelector('.history-spinner')).toBeNull();
    expect(container.querySelector('.history-warning')).toBeNull();
  });

  it('says there are no results only once all history is searched', async () => {
    const { container } = render(SearchBar, baseProps);
    await type(container, 'nothing');
    expect(count(container)).toBe('');
    await vi.advanceTimersByTimeAsync(350);
    await answer([]);
    expect(count(container)).toBe('No results');
  });

  it('asks for one text at a time, and drops the answer for an older one', async () => {
    const { container } = render(SearchBar, baseProps);
    await type(container, 'ab');
    await vi.advanceTimersByTimeAsync(350);
    await type(container, 'abc');
    await vi.advanceTimersByTimeAsync(350);
    expect(asked()).toEqual(['ab']);
    await answer(['x']);
    expect(asked()).toEqual(['ab', 'abc']);
    expect(count(container)).toBe('');
    await answer(['y'], { failed: true });
    expect(container.querySelector('.history-warning')).not.toBeNull();
  });

  it('asks again when the commits changed, not when only the working tree did', async () => {
    setCommits([commit({ hash: 'h1' })]);
    const { container } = render(SearchBar, baseProps);
    await type(container, 'fix');
    await vi.advanceTimersByTimeAsync(350);
    await answer(['h1']);
    setCommits([commit({ hash: 'UNCOMMITTED' }), commit({ hash: 'h1' })]);
    flushSync();
    await vi.advanceTimersByTimeAsync(350);
    expect(asked()).toHaveLength(1);
    setCommits([commit({ hash: 'h2' }), commit({ hash: 'h1' })]);
    flushSync();
    await vi.advanceTimersByTimeAsync(350);
    expect(asked()).toHaveLength(2);
  });

  it('looks for a single letter only after Enter', async () => {
    const { container } = render(SearchBar, baseProps);
    await type(container, 'x');
    await vi.advanceTimersByTimeAsync(350);
    expect(asked()).toEqual([]);
    await fireEvent.keyDown(container.querySelector('.search-input')!, { key: 'Enter' });
    expect(asked()).toEqual(['x']);
  });
});

describe('SearchBar — keyboard navigation', () => {
  it('Enter goes to next match when there are existing results', async () => {
    setCommits([
      commit({ hash: 'h1', subject: 'match a' }),
      commit({ hash: 'h2', subject: 'match b' }),
    ]);
    const onNavigate = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onNavigate });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'match' } });
    vi.advanceTimersByTime(150);
    onNavigate.mockClear();
    await fireEvent.keyDown(container.querySelector('.search-input')!, { key: 'Enter' });
    expect(onNavigate).toHaveBeenCalledWith('h2');
    await fireEvent.keyDown(container.querySelector('.search-input')!, { key: 'Enter' });
    expect(onNavigate).toHaveBeenLastCalledWith('h1'); // wraps
  });

  it('Enter right after an edit searches the new text instead of stepping through the old results', async () => {
    setCommits([commit({ hash: 'h1', subject: 'match a' }), commit({ hash: 'h2', subject: 'match b' }), commit({ hash: 'h3', subject: 'other' })]);
    const onNavigate = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onNavigate });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'match' } });
    vi.advanceTimersByTime(150);
    onNavigate.mockClear();
    await fireEvent.input(input, { target: { value: 'other' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    vi.advanceTimersByTime(150);
    expect(onNavigate.mock.calls).toEqual([['h3']]);
  });

  it('Shift+Enter navigates backwards (wraps to last)', async () => {
    setCommits([
      commit({ hash: 'h1', subject: 'match a' }),
      commit({ hash: 'h2', subject: 'match b' }),
    ]);
    const onNavigate = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onNavigate });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'match' } });
    vi.advanceTimersByTime(150);
    onNavigate.mockClear();
    await fireEvent.keyDown(container.querySelector('.search-input')!, { key: 'Enter', shiftKey: true });
    expect(onNavigate).toHaveBeenCalledWith('h2');
  });

  it('the Enter that ends an IME composition does not navigate', async () => {
    setCommits([
      commit({ hash: 'h1', subject: 'match a' }),
      commit({ hash: 'h2', subject: 'match b' }),
    ]);
    const onNavigate = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onNavigate });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'match' } });
    vi.advanceTimersByTime(150);
    onNavigate.mockClear();
    await fireEvent.keyDown(container.querySelector('.search-input')!, { key: 'Enter', isComposing: true });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('Escape with no open dropdown clears the query', async () => {
    setCommits([commit({ hash: 'h1', subject: 'x' })]);
    const onResults = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onResults });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'x' } });
    vi.advanceTimersByTime(150);
    const handled = !(await fireEvent.keyDown(container.querySelector('.search-bar')!, { key: 'Escape' }));
    expect(input.value).toBe('');
    // Marked handled, so the graph's own Esc (bisect, multi-select) skips it.
    expect(handled).toBe(true);
  });

  it('prev/next buttons are disabled when no matches', async () => {
    setCommits([commit({ hash: 'h1', subject: 'foo' })]);
    const { container } = render(SearchBar, baseProps);
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'zzz' } });
    vi.advanceTimersByTime(150);
    const navBtns = container.querySelectorAll<HTMLButtonElement>('.nav-btn');
    // up, down, close (3)
    expect(navBtns[0].disabled).toBe(true);
    expect(navBtns[1].disabled).toBe(true);
  });

  it('clicking the X button clears the search', async () => {
    setCommits([commit({ hash: 'h1', subject: 'foo' })]);
    const onResults = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onResults });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'foo' } });
    vi.advanceTimersByTime(150);
    onResults.mockClear();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.close-btn')!);
    expect(onResults).toHaveBeenCalledWith(null);
    expect(input.value).toBe('');
  });
});

describe('SearchBar — filter UI', () => {
  it('source filter button toggles dropdown open/closed', async () => {
    const { container } = render(SearchBar, { ...baseProps, remotes: ['origin'] });
    expect(container.querySelector('.dropdown')).toBeNull();
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[0]);
    expect(container.querySelector('.dropdown')).not.toBeNull();
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[0]);
    expect(container.querySelector('.dropdown')).toBeNull();
  });

  it('clicking a remote in the source filter calls onFilterChange', async () => {
    const onFilterChange = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, remotes: ['origin', 'upstream'], onFilterChange });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[0]);
    const items = container.querySelectorAll<HTMLButtonElement>('.dd-item');
    // items: [All, Local, origin, upstream]
    await fireEvent.click(items[2]);
    expect(onFilterChange).toHaveBeenCalledWith(['origin']);
  });

  it('"All" item clears the source filter', async () => {
    const onFilterChange = vi.fn();
    const { container } = render(SearchBar, {
      ...baseProps,
      remotes: ['origin'],
      remoteFilter: ['origin'],
      onFilterChange,
    });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[0]);
    const items = container.querySelectorAll<HTMLButtonElement>('.dd-item');
    await fireEvent.click(items[0]);
    expect(onFilterChange).toHaveBeenCalledWith([]);
  });

  it('Enter with empty query clears (no search posted)', async () => {
    setCommits([commit({ hash: 'h1', subject: 'foo' })]);
    const onResults = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onResults });
    onResults.mockClear();
    // Press Enter without typing anything — Enter with no matches and no query
    // falls through to doSearch(), which sees empty query and calls clear().
    await fireEvent.keyDown(container.querySelector('.search-input')!, { key: 'Enter' });
    expect(onResults).toHaveBeenLastCalledWith(null);
  });

  it('Enter inside a filter dropdown does not run the search', async () => {
    setCommits([commit({ hash: 'h1', subject: 'match a' }), commit({ hash: 'h2', subject: 'match b' })]);
    const onNavigate = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, remotes: ['origin'], onNavigate });
    await fireEvent.input(container.querySelector<HTMLInputElement>('.search-input')!, { target: { value: 'match' } });
    vi.advanceTimersByTime(150);
    onNavigate.mockClear();
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[0]);
    await fireEvent.keyDown(container.querySelector('.dd-item')!, { key: 'Enter' });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('Escape closes the open branch-filter dropdown without clearing the query', async () => {
    setCommits([commit({ hash: 'h1', subject: 'foo' })]);
    const branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }];
    const { container } = render(SearchBar, { ...baseProps, branches });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'foo' } });
    vi.advanceTimersByTime(150);
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    expect(container.querySelector('.dropdown')).not.toBeNull();
    await fireEvent.keyDown(container.querySelector('.search-bar')!, { key: 'Escape' });
    expect(container.querySelector('.dropdown')).toBeNull();
    expect(input.value).toBe('foo');
  });

  it('source filter outside click closes the dropdown', async () => {
    const { container } = render(SearchBar, { ...baseProps, remotes: ['origin'] });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[0]);
    expect(container.querySelector('.dropdown')).not.toBeNull();
    await fireEvent.mouseDown(document.body);
    expect(container.querySelector('.dropdown')).toBeNull();
  });

  it('branch filter outside click closes the dropdown', async () => {
    const { container } = render(SearchBar, {
      ...baseProps,
      branches: [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }],
    });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    expect(container.querySelector('.dropdown')).not.toBeNull();
    await fireEvent.mouseDown(document.body);
    expect(container.querySelector('.dropdown')).toBeNull();
  });

  it('Escape closes the open source-filter dropdown without clearing the query', async () => {
    setCommits([commit({ hash: 'h1', subject: 'foo' })]);
    const { container } = render(SearchBar, { ...baseProps, remotes: ['origin'] });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'foo' } });
    vi.advanceTimersByTime(150);
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[0]);
    expect(container.querySelector('.dropdown')).not.toBeNull();
    await fireEvent.keyDown(container.querySelector('.search-bar')!, { key: 'Escape' });
    expect(container.querySelector('.dropdown')).toBeNull();
    expect(input.value).toBe('foo');
  });
});

describe('SearchBar — HEAD keyword', () => {
  it('typing HEAD matches the commit carrying a head ref', async () => {
    setCommits([
      commit({ hash: 'h1', subject: 'one' }),
      commit({ hash: 'h2', subject: 'two', refs: [{ type: 'head', name: 'HEAD' }] }),
    ]);
    const onResults = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onResults });
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(input, { target: { value: 'HEAD' } });
    vi.advanceTimersByTime(150);
    const matched = onResults.mock.calls.at(-1)![0] as Set<string>;
    expect(matched.has('h2')).toBe(true);
    expect(matched.has('h1')).toBe(false);
  });
});

describe('SearchBar — branch filter', () => {
  const branches: BranchInfo[] = [
    { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' },
    { name: 'feature/login', current: false, ahead: 0, behind: 0, hash: 'h' },
    { name: 'origin/main', current: false, remote: 'origin', ahead: 0, behind: 0, hash: 'h' },
  ];

  it('lists local and remote branches grouped', async () => {
    const { container } = render(SearchBar, { ...baseProps, branches, remotes: ['origin'] });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    const items = Array.from(container.querySelectorAll('.dd-item')).map(el => el.textContent?.trim());
    expect(items.some(t => t?.includes('main'))).toBe(true);
    expect(items.some(t => t?.includes('feature/login'))).toBe(true);
    expect(items.some(t => t?.includes('origin/main'))).toBe(true);
  });

  it('clicking a branch fires onBranchFilterChange', async () => {
    const onBranchFilterChange = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, branches, onBranchFilterChange });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    const items = container.querySelectorAll<HTMLButtonElement>('.dd-item');
    const featureItem = Array.from(items).find(i => i.textContent?.includes('feature/login'))!;
    await fireEvent.click(featureItem);
    expect(onBranchFilterChange).toHaveBeenCalledWith(['feature/login']);
  });

  it('shows 200 branches per section and says how many more the search narrows', async () => {
    const many: BranchInfo[] = Array.from({ length: 250 }, (_, i) =>
      ({ name: `origin/b${i}`, current: false, remote: 'origin', ahead: 0, behind: 0, hash: 'h' }));
    const { container } = render(SearchBar, { ...baseProps, branches: many, remotes: ['origin'] });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    // 200 branches plus "All" and "Current".
    expect(container.querySelectorAll('.dd-item')).toHaveLength(202);
    expect(container.querySelector('.dd-more')?.textContent).toContain('50 more');
    const search = container.querySelector<HTMLInputElement>('.branch-search-wrap .menu-search-input')!;
    await fireEvent.input(search, { target: { value: 'b249' } });
    expect(Array.from(container.querySelectorAll('.dd-item')).some(el => el.textContent?.trim() === 'origin/b249')).toBe(true);
    expect(container.querySelector('.dd-more')).toBeNull();
  });

  it('typing in the branch search input narrows the list', async () => {
    const { container } = render(SearchBar, { ...baseProps, branches });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    const search = container.querySelector<HTMLInputElement>('.branch-search-wrap .menu-search-input')!;
    await fireEvent.input(search, { target: { value: 'feat' } });
    const items = Array.from(container.querySelectorAll('.dd-item')).map(el => el.textContent?.trim());
    expect(items.some(t => t?.includes('feature/login'))).toBe(true);
    expect(items.some(t => t === 'main')).toBe(false);
  });

  // #137: right below "All", and it filters by HEAD so it follows a checkout.
  it('"Current" toggles the checked-out branch, next to the branches picked by name', async () => {
    const onBranchFilterChange = vi.fn();
    const { container, rerender } = render(SearchBar, { ...baseProps, branches, branchFilter: ['main'], onBranchFilterChange });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    const current = () => container.querySelectorAll<HTMLButtonElement>('.dd-item')[1];
    expect(current().textContent?.trim()).toBe('Current');
    expect(current().getAttribute('aria-pressed')).toBe('false');
    await fireEvent.click(current());
    expect(onBranchFilterChange).toHaveBeenLastCalledWith(['main', 'HEAD']);

    await rerender({ branchFilter: ['HEAD'] });
    expect(current().getAttribute('aria-pressed')).toBe('true');
    await fireEvent.click(current());
    expect(onBranchFilterChange).toHaveBeenLastCalledWith([]);
  });

  it('leaves "Current" out when the source filter has no local branches', async () => {
    const { container } = render(SearchBar, { ...baseProps, branches, remotes: ['origin'], remoteFilter: ['origin'] });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    const items = Array.from(container.querySelectorAll('.dd-item')).map(el => el.textContent?.trim());
    expect(items).toEqual(['All', 'origin/main']);
  });

  it('"All branches" item clears the branch filter', async () => {
    const onBranchFilterChange = vi.fn();
    const { container } = render(SearchBar, {
      ...baseProps,
      branches,
      branchFilter: ['main'],
      onBranchFilterChange,
    });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.filter-btn')[1]);
    const items = container.querySelectorAll<HTMLButtonElement>('.dd-item');
    await fireEvent.click(items[0]);
    expect(onBranchFilterChange).toHaveBeenCalledWith([]);
  });
});

describe('SearchBar — jump to HEAD button', () => {
  it('is enabled and marked while HEAD is not among the loaded commits', () => {
    setCommits([commit({ hash: 'h1' })]);
    branchStore.head = { detached: false, hash: 'far' };
    const { container } = render(SearchBar, { ...baseProps });
    const btn = container.querySelector<HTMLButtonElement>('.head-btn')!;
    expect(btn.disabled).toBe(false);
    expect(btn.classList.contains('active')).toBe(true);
  });

  it('is disabled when no commit is HEAD', () => {
    setCommits([commit({ hash: 'h1' })]);
    const { container } = render(SearchBar, { ...baseProps });
    const btn = container.querySelector<HTMLButtonElement>('.head-btn')!;
    expect(btn).toBeTruthy();
    expect(btn.disabled).toBe(true);
  });

  it('is enabled and calls onJumpToHead when clicked', async () => {
    setCommits([commit({ hash: 'h1', refs: [{ type: 'head', name: 'HEAD' }] })]);
    const onJumpToHead = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onJumpToHead });
    const btn = container.querySelector<HTMLButtonElement>('.head-btn')!;
    expect(btn.disabled).toBe(false);
    await fireEvent.click(btn);
    expect(onJumpToHead).toHaveBeenCalled();
  });

  it('has the active class when headOffscreen is true', () => {
    setCommits([commit({ hash: 'h1', refs: [{ type: 'head', name: 'HEAD' }] })]);
    const { container } = render(SearchBar, { ...baseProps, headOffscreen: true });
    const btn = container.querySelector<HTMLButtonElement>('.head-btn')!;
    expect(btn.classList.contains('active')).toBe(true);
  });
});

describe('SearchBar — reflog commits toggle (#64)', () => {
  it('calls onToggleReflogCommits when clicked', async () => {
    const onToggleReflogCommits = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onToggleReflogCommits });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.reflog-btn')!);
    expect(onToggleReflogCommits).toHaveBeenCalledTimes(1);
  });

  it('reflects the on/off state via active class, aria-pressed and label', () => {
    const off = render(SearchBar, { ...baseProps, showReflogCommits: false }).container
      .querySelector<HTMLButtonElement>('.reflog-btn')!;
    expect(off.classList.contains('active')).toBe(false);
    expect(off.getAttribute('aria-pressed')).toBe('false');
    expect(off.getAttribute('aria-label')).toBe('Show Reflog Commits');

    const on = render(SearchBar, { ...baseProps, showReflogCommits: true }).container
      .querySelector<HTMLButtonElement>('.reflog-btn')!;
    expect(on.classList.contains('active')).toBe(true);
    expect(on.getAttribute('aria-pressed')).toBe('true');
    expect(on.getAttribute('aria-label')).toBe('Hide Reflog Commits');
  });

  it('explains that a filter hides reflog commits while it is on', () => {
    const btn = render(SearchBar, { ...baseProps, showReflogCommits: true, branchFilter: ['main'] }).container
      .querySelector<HTMLButtonElement>('.reflog-btn')!;
    expect(btn.getAttribute('aria-label')).toBe('Hide Reflog Commits (not shown while a filter is active)');
  });
});

describe('SearchBar — simplify graph toggle (#95)', () => {
  it('renders the simplify toggle right after the reflog toggle', () => {
    const { container } = render(SearchBar, { ...baseProps, simplifyGraph: false });
    const btn = container.querySelector<HTMLButtonElement>('.simplify-btn')!;
    expect(btn).not.toBeNull();
    expect(btn.previousElementSibling?.classList.contains('reflog-btn')).toBe(true);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(btn.getAttribute('aria-label')).toBe('Simplify Graph');
    expect(btn.textContent?.trim()).toBe('');
    expect(btn.querySelector('.codicon-fold')).not.toBeNull();
  });

  it('shows the active state and the full-graph label when on', () => {
    const btn = render(SearchBar, { ...baseProps, simplifyGraph: true }).container
      .querySelector<HTMLButtonElement>('.simplify-btn')!;
    expect(btn.classList.contains('active')).toBe(true);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.getAttribute('aria-label')).toBe('Show Full Graph');
    // On, the button unfolds the graph again, so the icon says so.
    expect(btn.querySelector('.codicon-unfold')).not.toBeNull();
    expect(btn.querySelector('.codicon-fold')).toBeNull();
  });

  it('calls onToggleSimplifyGraph when clicked', async () => {
    const onToggleSimplifyGraph = vi.fn();
    const { container } = render(SearchBar, { ...baseProps, onToggleSimplifyGraph });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.simplify-btn')!);
    expect(onToggleSimplifyGraph).toHaveBeenCalledTimes(1);
  });
});

describe('SearchBar — simplify toggle in a pinned view (#95)', () => {
  it('is disabled while a Show in Graph slice is pinned', async () => {
    const { uiStore } = await import('../../../lib/stores/ui.svelte');
    uiStore.slice = { hash: 'abc' };
    try {
      const onToggleSimplifyGraph = vi.fn();
      const btn = render(SearchBar, { ...baseProps, onToggleSimplifyGraph }).container
        .querySelector<HTMLButtonElement>('.simplify-btn')!;
      expect(btn.disabled).toBe(true);
    } finally {
      uiStore.slice = null;
    }
  });
});

describe('SearchBar — haystacks', () => {
  it('builds none while nobody searches, however often the commit list changes', () => {
    const build = vi.mocked(commitSearch.buildSearchHaystacks);
    render(SearchBar, baseProps);
    build.mockClear();
    setCommits([commit({ hash: 'h1' })]);
    flushSync();
    setCommits([commit({ hash: 'h1', subject: 'saved again' })]);
    flushSync();
    expect(build).not.toHaveBeenCalled();
  });
});
