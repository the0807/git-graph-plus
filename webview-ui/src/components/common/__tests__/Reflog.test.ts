import { describe, it, expect, beforeEach, vi } from 'vitest';
import { replyToLatest, settle, postFromHost } from '../../../__tests__/host-reply';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import Reflog from '../Reflog.svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { commitLinkRulesStore } from '../../../lib/stores/commit-link-rules.svelte';
import { modalStore } from '../../../lib/stores/modals.svelte';

import type { ReflogEntry } from '../../../lib/types';

function entry(over: Partial<ReflogEntry> = {}): ReflogEntry {
  return {
    hash: 'aaaaaaaa1111',
    shortHash: 'aaaaaaa',
    selector: 'HEAD@{0}',
    message: 'commit: do thing',
    date: new Date(Date.now() - 60_000).toISOString(),
    dangling: false,
    ...over,
  };
}

async function deliverReflog(entries: ReflogEntry[], hasMore = false) {
  replyToLatest('getReflog', 'reflogData', { entries, hasMore });
  await settle();
}

beforeEach(() => {
  // The modals the reflog opens render in ModalHost, as in the app.
  render(ModalHost, { flowConfig: null });
});

import { waitUntil } from '../../../__tests__/wait-until';

describe('Reflog — action colours', () => {
  it('takes each action\'s colour from the theme, not a fixed hex', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ message: 'commit: x' }), entry({ hash: 'b2', selector: 'HEAD@{1}', message: 'weird: x' })]);
    const dots = Array.from(container.querySelectorAll<HTMLElement>('.reflog-row .action-dot'));
    expect(dots.map(d => d.getAttribute('style'))).toEqual([
      expect.stringContaining('var(--action-green)'),
      expect.stringContaining('var(--action-neutral)'),
    ]);
  });
});

describe('Reflog — loading & data flow', () => {
  it('requests reflog on mount when active=true', () => {
    render(Reflog, { active: true });
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'getReflog'
    );
    expect(req).toBeDefined();
    const payload = (req!.data as { payload: { ref: string; limit: number } }).payload;
    expect(payload.ref).toBe('HEAD');
    expect(payload.limit).toBe(200);
  });

  it('does not double-fire getReflog when selectedRef changes', async () => {
    // Regression: $effect used to auto-track reads inside load(), so any
    // selectedRef/currentLimit mutation triggered an extra duplicate request.
    branchStore.branches = [
      { name: 'main', current: true, remote: undefined, upstream: undefined, ahead: 0, behind: 0, hash: 'h1' },
      { name: 'feat', current: false, remote: undefined, upstream: undefined, ahead: 0, behind: 0, hash: 'h2' },
    ];
    const { container } = render(Reflog, { active: true });
    await deliverReflog([]); // settle initial load
    globalThis.__postedMessages = [];

    // Open the ref dropdown — it's a custom .filter-btn + .dropdown, not
    // a <select>. The first .filter-btn is the ref filter (git-branch icon).
    const filterBtns = container.querySelectorAll<HTMLButtonElement>('.filter-btn');
    expect(filterBtns.length).toBeGreaterThan(0);
    await fireEvent.click(filterBtns[0]);

    // Pick a non-HEAD entry — find the dd-item whose text is 'feat'.
    const items = container.querySelectorAll<HTMLButtonElement>('.dropdown .dd-item');
    const featItem = Array.from(items).find(b => b.textContent?.includes('feat'));
    expect(featItem).toBeDefined();
    await fireEvent.click(featItem!);

    await waitFor(() => {
      const reqs = globalThis.__postedMessages.filter(
        (m) => (m.data as { type?: string }).type === 'getReflog'
      );
      // Exactly one — pre-fix, the $effect auto-tracked selectedRef and
      // re-fired load() on top of changeRef's manual post.
      expect(reqs.length).toBe(1);
      expect((reqs[0].data as { payload: { ref: string } }).payload.ref).toBe('feat');
    });
  });

  it('renders entries when reflogData arrives', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([
      entry({ selector: 'HEAD@{0}', message: 'commit: first', shortHash: 'aaa1111' }),
      entry({ selector: 'HEAD@{1}', message: 'checkout: moving from main to feat', shortHash: 'bbb2222' }),
    ]);
    await waitFor(() => {
      expect(container.querySelectorAll('.reflog-row').length).toBe(2);
    });
  });

  it('shows the empty state when no entries arrive', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([]);
    await waitFor(() => {
      expect(container.querySelector('.reflog-empty')).not.toBeNull();
    });
  });

  it('Load more bumps the limit by 200', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()], /* hasMore */ true);
    await waitFor(() => {
      expect(container.querySelector('.load-more-btn')).not.toBeNull();
    });
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.load-more-btn')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'getReflog'
    )!;
    expect((req.data as { payload: { limit: number } }).payload.limit).toBe(400);
  });

  it('a failed Load more keeps the entries shown', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()], /* hasMore */ true);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.load-more-btn')!);
    replyToLatest('getReflog', 'reflogData', { entries: [], hasMore: false, failed: true });
    await settle();
    expect(container.querySelectorAll('.reflog-row').length).toBe(1);
    expect(container.querySelector('.reflog-more-failed')).not.toBeNull();
    expect(container.querySelector('.load-more-btn')).not.toBeNull();
  });

  it('keeps Load more when the search matches none of the loaded entries', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ message: 'commit: one' })], /* hasMore */ true);
    const search = container.querySelector<HTMLInputElement>('.reflog-toolbar input, input[type="text"], input[type="search"]')!;
    await fireEvent.input(search, { target: { value: 'no-such-text' } });
    await waitFor(() => expect(container.querySelector('.reflog-empty')).not.toBeNull());
    expect(container.querySelector('.load-more-btn')).not.toBeNull();
  });

  it('repoChanged event re-requests when active', async () => {
    render(Reflog, { active: true });
    await deliverReflog([entry()]);
    globalThis.__postedMessages = [];
    postFromHost('repoChanged', { what: 'refs' });
    await waitFor(() => {
      expect(globalThis.__postedMessages.some(
        (m) => (m.data as { type?: string }).type === 'getReflog'
      )).toBe(true);
    });
  });

  it('an operation that writes no reflog entry (copying a hash) does not reload it', async () => {
    render(Reflog, { active: true });
    await deliverReflog([entry()]);
    globalThis.__postedMessages = [];
    postFromHost('operationComplete', { operation: 'copied' });
    await settle();
    expect(globalThis.__postedMessages).toEqual([]);
  });

  it('an operation that moves a ref reloads it', async () => {
    render(Reflog, { active: true });
    await deliverReflog([entry()]);
    globalThis.__postedMessages = [];
    postFromHost('operationComplete', { operation: 'reset' });
    await waitFor(() => {
      expect(globalThis.__postedMessages.some(
        (m) => (m.data as { type?: string }).type === 'getReflog'
      )).toBe(true);
    });
  });

  it('a working-tree change (a save) does not reload the reflog', async () => {
    render(Reflog, { active: true });
    await deliverReflog([entry()]);
    globalThis.__postedMessages = [];
    postFromHost('repoChanged', { what: 'status' });
    await settle();
    expect(globalThis.__postedMessages).toEqual([]);
  });

  it('repo switch resets the selected ref and clears stale entries before reloading', async () => {
    branchStore.branches = [
      { name: 'main', current: true, remote: undefined, upstream: undefined, ahead: 0, behind: 0, hash: 'h1' },
      { name: 'feat', current: false, remote: undefined, upstream: undefined, ahead: 0, behind: 0, hash: 'h2' },
    ];
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ message: 'commit: old repo' })]);

    const filterBtns = container.querySelectorAll<HTMLButtonElement>('.filter-btn');
    await fireEvent.click(filterBtns[0]);
    const items = container.querySelectorAll<HTMLButtonElement>('.dropdown .dd-item');
    await fireEvent.click(Array.from(items).find(b => b.textContent?.includes('feat'))!);
    globalThis.__postedMessages = [];

    postFromHost('repoChanged', { what: 'repo' });

    await waitFor(() => {
      expect(container.querySelector('.spinner')).not.toBeNull();
      expect(container.textContent).not.toContain('old repo');
      const req = globalThis.__postedMessages.find(
        (m) => (m.data as { type?: string }).type === 'getReflog'
      )!;
      expect((req.data as { payload: { ref: string; limit: number } }).payload).toMatchObject({ ref: 'HEAD', limit: 200 });
    });
  });
});

describe('Reflog — search and filter', () => {
  it('typing in the search input narrows the list', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([
      entry({ selector: 'HEAD@{0}', message: 'commit: alpha', shortHash: 'aaa' }),
      entry({ selector: 'HEAD@{1}', message: 'commit: beta', shortHash: 'bbb' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.reflog-row').length === 2);
    const search = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(search, { target: { value: 'alpha' } });
    await waitFor(() => {
      expect(container.querySelectorAll('.reflog-row').length).toBe(1);
    });
  });

  it('Escape clears a non-empty query', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    const search = container.querySelector<HTMLInputElement>('.search-input')!;
    await fireEvent.input(search, { target: { value: 'zzz' } });
    expect(search.value).toBe('zzz');
    const handled = !(await fireEvent.keyDown(container.querySelector('.search-bar')!, { key: 'Escape' }));
    expect(search.value).toBe('');
    expect(handled).toBe(true);
  });

  it('action filter dropdown toggles open and filters by selected action', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([
      entry({ selector: 'HEAD@{0}', message: 'commit: x' }),
      entry({ selector: 'HEAD@{1}', message: 'checkout: y' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.reflog-row').length === 2);
    const filterBtns = container.querySelectorAll<HTMLButtonElement>('.filter-btn');
    // action dropdown is the second filter-btn
    await fireEvent.click(filterBtns[1]);
    const items = container.querySelectorAll<HTMLButtonElement>('.dd-item');
    const commitItem = Array.from(items).find(i => i.textContent?.trim().endsWith('commit'))!;
    await fireEvent.click(commitItem);
    await waitFor(() => {
      expect(container.querySelectorAll('.reflog-row').length).toBe(1);
    });
  });

  it('dangling-only toggle filters non-dangling entries', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([
      entry({ selector: 'HEAD@{0}', message: 'commit: a' }),
      entry({ selector: 'HEAD@{1}', message: 'commit: b', dangling: true }),
    ]);
    await waitUntil(() => container.querySelectorAll('.reflog-row').length === 2);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.toggle-btn')!);
    await waitFor(() => {
      expect(container.querySelectorAll('.reflog-row').length).toBe(1);
    });
  });

  it('ref dropdown lists HEAD and local branches; switching posts a new request', async () => {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' },
      { name: 'feat', current: false, ahead: 0, behind: 0, hash: 'h' },
    ];
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    const filterBtns = container.querySelectorAll<HTMLButtonElement>('.filter-btn');
    await fireEvent.click(filterBtns[0]);
    const items = Array.from(container.querySelectorAll<HTMLButtonElement>('.dd-item'));
    const labels = items.map(i => i.textContent?.trim());
    expect(labels.some(l => l === 'HEAD')).toBe(true);
    expect(labels.some(l => l === 'main')).toBe(true);
    expect(labels.some(l => l === 'feat')).toBe(true);
    globalThis.__postedMessages = [];
    await fireEvent.click(items.find(i => i.textContent?.trim() === 'feat')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'getReflog'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { ref: string; limit: number } }).payload).toMatchObject({ ref: 'feat', limit: 200 });
  });
});

describe('Reflog — ref menu search', () => {
  const refs = (container: HTMLElement) => [...container.querySelectorAll('.dd-ref-name')].map(e => e.textContent);

  it('narrows the branches, keeps HEAD, and starts over after a pick', async () => {
    branchStore.branches = ['main', 'feature/login', 'feature/logout']
      .map(name => ({ name, current: name === 'main', ahead: 0, behind: 0, hash: 'h' }));
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    const button = container.querySelector<HTMLButtonElement>('.filter-btn')!;
    await fireEvent.click(button);
    await fireEvent.input(container.querySelector('.dropdown .menu-search-input')!, { target: { value: 'LOGIN' } });
    expect(refs(container)).toEqual(['HEAD', 'feature/login']);
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.dropdown .dd-item')[1]);
    await fireEvent.click(button);
    expect(refs(container)).toHaveLength(4);
  });

  it('caps a long list and says how many are left', async () => {
    branchStore.branches = Array.from({ length: 250 }, (_, i) => ({ name: `b${i}`, current: false, ahead: 0, behind: 0, hash: 'h' }));
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await fireEvent.click(container.querySelector('.filter-btn')!);
    expect(refs(container)).toHaveLength(201);
    expect(container.querySelector('.dd-more')!.textContent).toContain('50 more');
  });
});

describe('Reflog — selected entry', () => {
  it('highlights the clicked entry until another commit takes its place', async () => {
    const { container } = render(Reflog, { active: true });
    const a = entry({ selector: 'HEAD@{0}', hash: 'aaaa0000' });
    const b = entry({ selector: 'HEAD@{1}', hash: 'bbbb1111' });
    await deliverReflog([a, b]);
    const selected = () => [...container.querySelectorAll('.reflog-row')].map(r => r.classList.contains('selected'));
    expect(selected()).toEqual([false, false]);

    // What a click does to a focusable row.
    container.querySelectorAll<HTMLElement>('.reflog-row')[1].focus();
    await settle();
    expect(selected()).toEqual([false, true]);

    // A new entry shifts the selectors: HEAD@{1} is now another commit.
    postFromHost('repoChanged', { what: 'refs' });
    await deliverReflog([entry({ selector: 'HEAD@{0}', hash: 'cccc2222' }), { ...a, selector: 'HEAD@{1}' }, { ...b, selector: 'HEAD@{2}' }]);
    expect(selected()).toEqual([false, false, false]);
  });
});

describe('Reflog — double-click', () => {
  it('shows the entry in the graph, as Enter does', async () => {
    const onShowInGraph = vi.fn();
    const { container } = render(Reflog, { active: true, onShowInGraph });
    await deliverReflog([entry({ hash: 'cafe1234' })]);
    await fireEvent.dblClick(container.querySelector('.reflog-row .reflog-msg')!);
    expect(onShowInGraph).toHaveBeenCalledExactlyOnceWith('cafe1234');
  });

  it('leaves a double-click on a link in the message to the link', async () => {
    commitLinkRulesStore.set([{ pattern: '#(\\d+)', url: 'https://gh/issues/$1' }]);
    const onShowInGraph = vi.fn();
    const { container } = render(Reflog, { active: true, onShowInGraph });
    await deliverReflog([entry({ message: 'commit: fix #12' })]);
    await fireEvent.dblClick(container.querySelector('.reflog-msg a')!);
    expect(onShowInGraph).not.toHaveBeenCalled();
  });
});

describe('Reflog — elapsed column', () => {
  it('is as wide as the widest elapsed time, so none is cut off', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { width: this.textContent!.length * 20 } as DOMRect;
    });
    const { container } = render(Reflog, { active: true });
    const width = container.querySelector<HTMLElement>('.reflog-wrapper')!.style.getPropertyValue('--date-col-width');
    expect(width).toBe(`${'yesterday'.length * 20 + 1}px`);
  });
});

describe('Reflog — relativeTime branches', () => {
  function entryAt(date: Date) {
    return entry({ date: date.toISOString() });
  }
  async function deliverAt(date: Date) {
    await deliverReflog([entryAt(date)]);
  }

  it('formats minutes-old entries with the minute key', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverAt(new Date(Date.now() - 5 * 60 * 1000));
    await waitUntil(() => container.querySelector('.reflog-row'));
    expect(container.querySelector('.reflog-row .col-date')?.textContent ?? '').toMatch(/5m/i);
  });

  it('formats hours-old entries with "hour" key', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverAt(new Date(Date.now() - 3 * 60 * 60 * 1000));
    await waitUntil(() => container.querySelector('.reflog-row'));
    expect(container.querySelector('.reflog-row .col-date')?.textContent ?? '').toMatch(/hour|h/i);
  });

  it('formats days-old entries with "day" key', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverAt(new Date(Date.now() - 5 * 24 * 60 * 60 * 1000));
    await waitUntil(() => container.querySelector('.reflog-row'));
    expect(container.querySelector('.reflog-row .col-date')?.textContent ?? '').toMatch(/day|d/i);
  });

  it('formats months-old entries with "month" key', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverAt(new Date(Date.now() - 100 * 24 * 60 * 60 * 1000));
    await waitUntil(() => container.querySelector('.reflog-row'));
    expect(container.querySelector('.reflog-row .col-date')?.textContent ?? '').toMatch(/month|mo/i);
  });

  it('formats years-old entries with "year" key', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverAt(new Date(Date.now() - 400 * 24 * 60 * 60 * 1000));
    await waitUntil(() => container.querySelector('.reflog-row'));
    expect(container.querySelector('.reflog-row .col-date')?.textContent ?? '').toMatch(/year|y/i);
  });

  it('returns the raw date string when the date is invalid', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ date: 'not a real date' })]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    expect(container.querySelector('.reflog-row .col-date')?.textContent).toContain('not a real date');
  });

  it('returns empty string when date is empty', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ date: '' })]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    expect(container.querySelector('.reflog-row .col-date')?.textContent?.trim()).toBe('');
  });

  it('Escape with nothing open and empty query blurs the input', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    const input = container.querySelector<HTMLInputElement>('.search-input')!;
    input.focus();
    expect(document.activeElement).toBe(input);
    await fireEvent.keyDown(container.querySelector('.search-bar')!, { key: 'Escape' });
    expect(document.activeElement).not.toBe(input);
  });
});

describe('Reflog — action parsing and display', () => {
  it('renders action type tag and sub-action for "commit (amend)"', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ message: 'commit (amend): tweak' })]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    expect(container.querySelector('.action-type')?.textContent?.trim()).toBe('commit');
    expect(container.querySelector('.sub-action-tag')?.textContent?.trim().toLowerCase()).toContain('amend');
  });

  it('shows dangling indicator and warning icon for dangling rows', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ dangling: true })]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    const row = container.querySelector('.reflog-row')!;
    expect(row.classList.contains('dangling')).toBe(true);
    expect(row.querySelector('.dangling-icon')).not.toBeNull();
  });

  it('uses the selector index as the # column label', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ selector: 'HEAD@{7}' })]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    const idxCells = container.querySelectorAll('.col-idx');
    // First .col-idx is the header ('#'); the next one is the row label.
    expect(idxCells[idxCells.length - 1].textContent?.trim()).toBe('7');
  });
});

describe('Reflog — context menu', () => {
  async function openContextMenu(container: HTMLElement) {
    const row = container.querySelector('.reflog-row')!;
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await waitUntil(() => document.querySelector('.context-menu'));
  }

  it('right-click opens a context menu with copy/checkout/reset actions', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    await openContextMenu(container);
    const labels = [...document.querySelectorAll('.context-menu [role="menuitem"]')].map(b => b.textContent ?? '');
    expect(labels.some(l => /copy/i.test(l))).toBe(true);
    expect(labels.some(l => /checkout/i.test(l))).toBe(true);
    expect(labels.some(l => /reset/i.test(l))).toBe(true);
  });

  it('"Reset to..." action opens the ResetModal', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    await openContextMenu(container);
    const resetItem = Array.from(document.querySelectorAll<HTMLButtonElement>('button, [role="menuitem"]'))
      .find(b => /reset/i.test(b.textContent ?? ''))!;
    expect(resetItem).not.toBeUndefined();
    await fireEvent.click(resetItem);
    // The menu item itself says Reset: wait for the modal, not the word.
    await waitUntil(() => document.querySelector('.modal'));
    expect(modalStore.reset.show).toBe(true);
  });

  it('"Checkout commit" action opens the CheckoutCommitModal', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    await openContextMenu(container);
    const checkoutItem = Array.from(document.querySelectorAll<HTMLButtonElement>('button, [role="menuitem"]'))
      .find(b => /checkout/i.test(b.textContent ?? ''))!;
    expect(checkoutItem).not.toBeUndefined();
    await fireEvent.click(checkoutItem);
    // The row already shows the hash: wait for the modal itself.
    await waitUntil(() => document.querySelector('.modal'));
    expect(modalStore.checkoutCommit.show).toBe(true);
  });

  it('"Copy SHA" action posts copyToClipboard with the commit hash', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ hash: 'fullSha12345' })]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    await openContextMenu(container);
    const copyItem = Array.from(document.querySelectorAll<HTMLButtonElement>('button, [role="menuitem"]'))
      .find(b => /sha|copy/i.test(b.textContent ?? ''))!;
    globalThis.__postedMessages = [];
    await fireEvent.click(copyItem);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'copyToClipboard'
    );
    expect((req!.data as { payload: { text: string } }).payload.text).toBe('fullSha12345');
  });
});

describe('Reflog — modal action callbacks', () => {
  async function openContextMenuAndClick(container: HTMLElement, label: RegExp) {
    const row = container.querySelector('.reflog-row')!;
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await waitUntil(() => document.querySelector('.context-menu'));
    const item = Array.from(document.querySelectorAll<HTMLButtonElement>('button, [role="menuitem"]'))
      .find(b => label.test(b.textContent ?? ''))!;
    await fireEvent.click(item);
  }

  it('ResetModal confirm (Reset) posts reset with the entry hash', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ hash: 'targetHash9' })]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    await openContextMenuAndClick(container, /reset/i);
    await waitUntil(() => document.querySelector('.modal button.danger-btn'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.danger-btn')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'reset'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { ref: string; mode: string } }).payload).toMatchObject({
      ref: 'targetHash9',
    });
  });

  it('ResetModal cancel (X) closes without posting reset', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    await openContextMenuAndClick(container, /reset/i);
    await waitUntil(() => document.querySelector('.modal'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal .modal-close')!);
    await waitFor(() => expect(document.querySelector('.modal')).toBeNull());
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'reset'
    )).toBe(false);
  });

  it('CheckoutCommitModal confirm posts checkout', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ hash: 'fullHash7' })]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    await openContextMenuAndClick(container, /checkout/i);
    await waitUntil(() => document.querySelector('.modal'));
    // CheckoutCommitModal asks whether the tree is dirty on mount.
    replyToLatest('checkDirty', 'dirtyState', { dirty: false });
    await waitUntil(() => document.querySelector('.modal button.primary:not([disabled])'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'checkout'
    );
    expect(req).toBeDefined();
  });
});

describe('Reflog — dropdown outside click and clear', () => {
  it('ref dropdown outside click closes the dropdown', async () => {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' },
    ];
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    const filterBtns = container.querySelectorAll<HTMLButtonElement>('.filter-btn');
    await fireEvent.click(filterBtns[0]);
    expect(container.querySelector('.dropdown')).not.toBeNull();
    await fireEvent.mouseDown(document.body);
    await waitFor(() => {
      expect(container.querySelector('.dropdown')).toBeNull();
    });
  });

  it('action dropdown outside click closes the dropdown', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    const filterBtns = container.querySelectorAll<HTMLButtonElement>('.filter-btn');
    await fireEvent.click(filterBtns[1]);
    expect(container.querySelector('.dropdown')).not.toBeNull();
    await fireEvent.mouseDown(document.body);
    await waitFor(() => {
      expect(container.querySelector('.dropdown')).toBeNull();
    });
  });

  it('"All" action clears the selected actions filter', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([
      entry({ selector: 'HEAD@{0}', message: 'commit: a' }),
      entry({ selector: 'HEAD@{1}', message: 'checkout: b' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.reflog-row').length === 2);
    const filterBtns = container.querySelectorAll<HTMLButtonElement>('.filter-btn');
    await fireEvent.click(filterBtns[1]);
    const items = container.querySelectorAll<HTMLButtonElement>('.dd-item');
    const commitItem = Array.from(items).find(i => i.textContent?.trim().endsWith('commit'))!;
    await fireEvent.click(commitItem);
    await waitFor(() => {
      expect(container.querySelectorAll('.reflog-row').length).toBe(1);
    });
    // Dropdown stays open after toggleAction; click the first dd-item ("All")
    const itemsStillOpen = container.querySelectorAll<HTMLButtonElement>('.dd-item');
    expect(itemsStillOpen.length).toBeGreaterThan(0);
    await fireEvent.click(itemsStillOpen[0]); // "All"
    await waitFor(() => {
      expect(container.querySelectorAll('.reflog-row').length).toBe(2);
    });
  });
});

describe('Reflog — New Branch', () => {
  it('context menu "New Branch" opens the create-branch modal at the entry hash', async () => {
    modalStore.closeAll();
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry({ hash: 'cafebabe1234', shortHash: 'cafebabe' })]);
    await waitUntil(() => container.querySelector('.reflog-row'));

    await fireEvent.contextMenu(container.querySelector('.reflog-row')!, { clientX: 10, clientY: 10 });

    const item = Array.from(document.querySelectorAll<HTMLButtonElement>('button, [role="menuitem"]'))
      .find(b => /^new branch$/i.test((b.textContent ?? '').trim()));
    expect(item).toBeDefined();

    await fireEvent.click(item!);
    expect(modalStore.createBranch.show).toBe(true);
    expect(modalStore.createBranch.startPoint).toBe('cafebabe1234');
    modalStore.closeAll();
  });
});

describe('Reflog — keyboard', () => {
  it('lets Tab reach one row, the arrows move between rows, and Enter show it in the graph', async () => {
    const onShowInGraph = vi.fn();
    const { container } = render(Reflog, { active: true, onShowInGraph });
    await deliverReflog([
      entry({ selector: 'HEAD@{0}', hash: 'aaaa0000' }),
      entry({ selector: 'HEAD@{1}', hash: 'bbbb1111' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.reflog-row').length === 2);
    const rows = () => [...container.querySelectorAll<HTMLElement>('.reflog-row')];
    expect(rows().map(r => r.tabIndex)).toEqual([0, -1]);
    rows()[0].focus();
    await fireEvent.keyDown(rows()[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rows()[1]);
    await waitFor(() => expect(rows().map(r => r.tabIndex)).toEqual([-1, 0]));
    await fireEvent.keyDown(rows()[1], { key: 'Enter' });
    expect(onShowInGraph).toHaveBeenCalledWith('bbbb1111');
    await fireEvent.keyDown(rows()[1], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(rows()[0]);
  });
});

describe('Reflog — Show in Graph', () => {
  it('context menu contains "Show in Graph" and invokes onShowInGraph with the entry hash', async () => {
    const onShowInGraph = vi.fn();
    const { container } = render(Reflog, { active: true, onShowInGraph });
    await deliverReflog([entry({ hash: 'cafebabe1234', shortHash: 'cafebabe' })]);
    await waitUntil(() => container.querySelector('.reflog-row'));

    await fireEvent.contextMenu(container.querySelector('.reflog-row')!, { clientX: 10, clientY: 10 });

    const item = Array.from(document.querySelectorAll<HTMLButtonElement>('button, [role="menuitem"]'))
      .find(b => /show in graph/i.test(b.textContent ?? ''));
    expect(item).toBeDefined();

    await fireEvent.click(item!);
    expect(onShowInGraph).toHaveBeenCalledWith('cafebabe1234');
  });

  it('keeps the existing reset/checkout/copy actions in the menu', async () => {
    const { container } = render(Reflog, { active: true });
    await deliverReflog([entry()]);
    await waitUntil(() => container.querySelector('.reflog-row'));
    await fireEvent.contextMenu(container.querySelector('.reflog-row')!, { clientX: 10, clientY: 10 });
    await waitFor(() => {
      const text = document.body.textContent ?? '';
      expect(text).toMatch(/reset|checkout|sha/i);
      expect(text).toMatch(/show in graph/i);
    });
  });
});
