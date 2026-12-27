import { describe, it, expect, beforeEach, vi } from 'vitest';
import { replyToLatest, settle, postFromHost, answerDirty } from '../../../__tests__/host-reply';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import InteractiveRebase from '../InteractiveRebase.svelte';
import type { Commit } from '../../../lib/types';
import { waitUntil } from '../../../__tests__/wait-until';

function commit(over: Partial<Commit>): Commit {
  return {
    hash: over.hash ?? 'h',
    abbreviatedHash: (over.hash ?? 'h').slice(0, 7),
    author: { name: 'A', email: 'a@x.com', date: '' },
    committer: { name: 'A', email: 'a@x.com', date: '' },
    subject: 'subject',
    body: '',
    parents: [],
    refs: [],
    ...over,
  };
}

async function deliverCommits(commits: Commit[]) {
  replyToLatest('getRebaseCommits', 'rebaseCommitsData', { commits });
  await settle();
}

function rebaseRequest() {
  return globalThis.__postedMessages.find(
    (m) => (m.data as { type?: string }).type === 'interactiveRebase'
  ) as { data: { payload: { base: string | null; autostash?: boolean; todos: Array<{ action: string; hash: string; message?: string }> } } } | undefined;
}

/** Press on `from` and move to `to`, still held. */
async function dragRow(from: Element, to: Element) {
  const place = (el: Element) => Number(el.closest<HTMLElement>('[data-todo-index]')!.dataset.todoIndex) * 26;
  const layout = [
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return place(this); }),
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(26),
    vi.spyOn(to.closest('.todo-list')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 400)),
  ];
  const at = (type: string, y: number) => new MouseEvent(type, { clientX: 10, clientY: y, bubbles: true });
  // Past the middle of the row to swap with.
  const start = place(from) + 13;
  const end = place(to) + (place(to) < start ? 5 : 21);
  await fireEvent(from, at('pointerdown', start));
  await fireEvent(window, at('pointermove', end));
  for (const spy of layout) spy.mockRestore();
}

const baseProps = {
  base: 'baseHash1234567',
  branchName: 'feature/x',
  baseSubject: 'init',
  onClose: vi.fn(),
};

beforeEach(() => {
  globalThis.__postedMessages = [];
});

describe('InteractiveRebase — initial flow', () => {
  it('requests rebase commits on mount with the base', () => {
    render(InteractiveRebase, baseProps);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'getRebaseCommits'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { base: string } }).payload.base).toBe('baseHash1234567');
  });

  it('shows loading spinner before commits arrive', () => {
    const { container } = render(InteractiveRebase, baseProps);
    expect(container.querySelector('.rebase-loading')).not.toBeNull();
  });

  it('shows empty state when zero commits returned', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([]);
    await waitFor(() => {
      expect(container.querySelector('.rebase-empty')).not.toBeNull();
    });
  });

  it('renders one todo row per commit', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
      commit({ hash: 'c3', subject: 'three' }),
    ]);
    await waitFor(() => {
      expect(container.querySelectorAll('.todo-item').length).toBe(3);
    });
  });
});

describe('InteractiveRebase — action changes', () => {
  it('changing an action via the dropdown updates the badge label', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    // Open the second badge dropdown (squash/fixup are disabled on the first row)
    await fireEvent.click(badges[1]);
    await waitUntil(() => container.querySelector('.action-dropdown'));
    const opts = container.querySelectorAll<HTMLButtonElement>('.action-option');
    const dropOpt = Array.from(opts).find(o => o.textContent?.toLowerCase().includes('drop'))!;
    await fireEvent.click(dropOpt);
    await waitFor(() => {
      expect(badges[1].textContent?.toLowerCase()).toContain('drop');
    });
  });

  it('moves through the action menu with the arrow keys, and Esc closes it back to the badge', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    badges[1].focus();
    await fireEvent.click(badges[1]);
    const menu = await waitUntil(() => container.querySelector<HTMLElement>('.action-dropdown')!);
    await waitFor(() => expect(document.activeElement?.textContent).toContain('Pick'));
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('Reword');
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement?.textContent).toContain('Drop');
    // The keys stay in the menu: the list's selection doesn't move.
    expect(container.querySelectorAll('.todo-item.selected')[0]).toBe(container.querySelectorAll('.todo-item')[0]);
    await fireEvent.keyDown(menu, { key: 'Escape' });
    expect(container.querySelector('.action-dropdown')).toBeNull();
    expect(document.activeElement).toBe(badges[1]);
  });

  it('closes the action menu when the list scrolls away under it', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([commit({ hash: 'c1', subject: 'one' })]);
    await waitUntil(() => container.querySelector('.todo-item'));
    await fireEvent.click(container.querySelector('.action-badge')!);
    const menu = await waitUntil(() => container.querySelector<HTMLElement>('.action-dropdown')!);
    await fireEvent.scroll(menu);
    expect(container.querySelector('.action-dropdown')).not.toBeNull();
    await fireEvent.scroll(container.querySelector('.todo-list')!);
    expect(container.querySelector('.action-dropdown')).toBeNull();
  });

  it('drop warning appears when at least one row is set to drop', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    expect(container.querySelector('.modal-warning--danger')).toBeNull();
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    await fireEvent.click(badges[1]);
    const opts = container.querySelectorAll<HTMLButtonElement>('.action-option');
    await fireEvent.click(Array.from(opts).find(o => o.textContent?.toLowerCase().includes('drop'))!);
    await waitFor(() => {
      expect(container.querySelector('.modal-warning--danger')).not.toBeNull();
    });
  });

  it('squash and fixup options are disabled for the first (oldest) row', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    await fireEvent.click(badges[0]);
    const opts = container.querySelectorAll<HTMLButtonElement>('.action-option');
    const squash = Array.from(opts).find(o => o.textContent?.toLowerCase().includes('squash')) as HTMLButtonElement;
    const fixup = Array.from(opts).find(o => o.textContent?.toLowerCase().includes('fixup')) as HTMLButtonElement;
    expect(squash.disabled).toBe(true);
    expect(fixup.disabled).toBe(true);
  });

  it('selecting reword shows an editable message input', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    await fireEvent.click(badges[1]);
    const opts = container.querySelectorAll<HTMLButtonElement>('.action-option');
    await fireEvent.click(Array.from(opts).find(o => o.textContent?.toLowerCase().includes('reword'))!);
    await waitFor(() => {
      const inputs = container.querySelectorAll('.todo-message-input');
      expect(inputs.length).toBeGreaterThan(0);
    });
  });

  it('pre-fills the full commit message (subject + body) when selecting reword on a commit with body', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one', body: 'line two\nline three' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    await fireEvent.click(badges[0]);
    const opts = container.querySelectorAll<HTMLButtonElement>('.action-option');
    await fireEvent.click(Array.from(opts).find(o => o.textContent?.toLowerCase().includes('reword'))!);
    await waitFor(() => {
      const textarea = container.querySelector<HTMLTextAreaElement>('.todo-message-input');
      expect(textarea).not.toBeNull();
      expect(textarea!.value).toContain('line two');
      expect(textarea!.value).toContain('line three');
      expect(textarea!.value).toContain('one');
    });
  });

  it('shows combined subject+body for squash-target, excluding fixup messages', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'a', subject: 'target', body: 'target body' }),
      commit({ hash: 'b', subject: 'squash msg', body: 'squash body' }),
      commit({ hash: 'c', subject: 'fixup msg', body: 'fixup body' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    // Squash commit b, fixup commit c
    await fireEvent.click(badges[1]);
    const squashOpts = container.querySelectorAll<HTMLButtonElement>('.action-option');
    await fireEvent.click(Array.from(squashOpts).find(o => o.textContent?.toLowerCase().includes('squash'))!);
    await fireEvent.click(badges[2]);
    const fixupOpts = container.querySelectorAll<HTMLButtonElement>('.action-option');
    await fireEvent.click(Array.from(fixupOpts).find(o => o.textContent?.toLowerCase().includes('fixup'))!);
    await waitFor(() => {
      const textarea = container.querySelector<HTMLTextAreaElement>('.todo-message-input');
      expect(textarea).not.toBeNull();
      expect(textarea!.value).toContain('target');
      expect(textarea!.value).toContain('target body');
      expect(textarea!.value).toContain('squash msg');
      expect(textarea!.value).toContain('squash body');
      // fixup messages should be excluded
      expect(textarea!.value).not.toContain('fixup msg');
      expect(textarea!.value).not.toContain('fixup body');
    });
  });
});

describe('InteractiveRebase — submit', () => {
  it('Start button is disabled until something changes', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const start = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(start.disabled).toBe(true);
  });

  it('Start posts interactiveRebase with current todos and calls onClose', async () => {
    const onClose = vi.fn();
    const { container } = render(InteractiveRebase, { ...baseProps, onClose });
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    await fireEvent.click(badges[1]);
    const opts = container.querySelectorAll<HTMLButtonElement>('.action-option');
    await fireEvent.click(Array.from(opts).find(o => o.textContent?.toLowerCase().includes('drop'))!);
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    await answerDirty(false);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'interactiveRebase'
    );
    expect(req).toBeDefined();
    const payload = (req!.data as { payload: { base: string; todos: Array<{ action: string; hash: string }> } }).payload;
    expect(payload.base).toBe('baseHash1234567');
    expect(payload.todos.map(t => t.action)).toEqual(['pick', 'drop']);
    expect(payload.todos.map(t => t.hash)).toEqual(['c1', 'c2']);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('InteractiveRebase — reordering', () => {
  it('Shift+ArrowDown on row 0 swaps it with row 1', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 2);
    // Row 0 is selected on load.
    await fireEvent.keyDown(window, { key: 'ArrowDown', shiftKey: true });
    await waitFor(() => {
      const hashes = Array.from(container.querySelectorAll('.todo-hash')).map(h => h.textContent?.trim());
      expect(hashes).toEqual(['c2', 'c1']);
    });
  });

  it('reordering enables the Start button (hasChanges via orderChanged)', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 2);
    await fireEvent.keyDown(window, { key: 'ArrowDown', shiftKey: true });
    await waitFor(() => {
      const start = container.querySelector<HTMLButtonElement>('button.primary')!;
      expect(start.disabled).toBe(false);
    });
  });

  it('Shift+ArrowUp on row 1 swaps it with row 0', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 2);
    await fireEvent.keyDown(window, { key: 'ArrowDown' }); // select row 1
    await fireEvent.keyDown(window, { key: 'ArrowUp', shiftKey: true });
    await waitFor(() => {
      const hashes = Array.from(container.querySelectorAll('.todo-hash')).map(h => h.textContent?.trim());
      expect(hashes).toEqual(['c2', 'c1']);
    });
  });

  it('drag-over from row 1 onto row 0 reorders', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 2);
    const items = container.querySelectorAll<HTMLDivElement>('.todo-item');
    await dragRow(items[1], items[0]);
    await fireEvent(window, new MouseEvent('pointerup'));
    await waitFor(() => {
      const hashes = Array.from(container.querySelectorAll('.todo-hash')).map(h => h.textContent?.trim());
      expect(hashes).toEqual(['c2', 'c1']);
    });
    // The selection moved with the dragged row (c2, now row 0).
    expect(container.querySelector('.todo-item.selected .todo-hash')?.textContent?.trim()).toBe('c2');
  });

  // A native drag leaves the pointer to the system, which shows an arrow.
  it('shows the closed hand and the row under the pointer while one is dragged', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 2);
    const items = container.querySelectorAll<HTMLDivElement>('.todo-item');
    expect(items[1].hasAttribute('draggable')).toBe(false);
    await dragRow(items[1], items[0]);
    expect(document.body.classList.contains('pointer-dragging')).toBe(true);
    expect(document.querySelector('body > .todo-item.drag-ghost .todo-hash')?.textContent?.trim()).toBe('c2');
    await fireEvent(window, new MouseEvent('pointerup'));
    expect(document.body.classList.contains('pointer-dragging')).toBe(false);
    expect(document.querySelector('.drag-ghost')).toBeNull();
  });

  it('tells a subject only where the row has no room for it', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([commit({ hash: 'c1', subject: 'one' })]);
    const subject = await waitFor(() => container.querySelector<HTMLElement>('.todo-subject')!);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const tip = (scrollWidth: number) => {
      Object.defineProperties(subject, { scrollWidth: { value: scrollWidth, configurable: true }, clientWidth: { value: 100, configurable: true } });
      subject.dispatchEvent(new MouseEvent('mouseenter'));
      vi.advanceTimersByTime(600);
      const shown = document.querySelector('.vsg-tooltip')?.textContent;
      subject.dispatchEvent(new MouseEvent('mouseleave'));
      return shown;
    };
    try {
      expect(tip(100)).toBeUndefined();
      expect(tip(300)).toBe('one');
    } finally { vi.useRealTimers(); }
  });

  it('Escape during a drag ends the drag, not the dialog', async () => {
    const onClose = vi.fn();
    const { container } = render(InteractiveRebase, { ...baseProps, onClose });
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 2);
    const items = container.querySelectorAll<HTMLDivElement>('.todo-item');
    await dragRow(items[1], items[0]);
    await fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(document.querySelector('.drag-ghost')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a press in a message box selects its text instead of dragging the row', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 2);
    await fireEvent.keyDown(window, { key: 'r' });
    const box = await waitFor(() => container.querySelector<HTMLTextAreaElement>('.todo-message-input')!);
    await dragRow(box, container.querySelectorAll<HTMLDivElement>('.todo-item')[1]);
    expect(document.querySelector('.drag-ghost')).toBeNull();
  });

  it('closing the dialog mid-drag takes the dragged row with it', async () => {
    const { container, unmount } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 2);
    const items = container.querySelectorAll<HTMLDivElement>('.todo-item');
    await dragRow(items[1], items[0]);
    unmount();
    expect(document.querySelector('.drag-ghost')).toBeNull();
    expect(document.body.classList.contains('pointer-dragging')).toBe(false);
  });

  it('Shift+Arrow keeps the moved row selected', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
      commit({ hash: 'c3', subject: 'three' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 3);
    await fireEvent.keyDown(window, { key: 'ArrowDown', shiftKey: true });
    await fireEvent.keyDown(window, { key: 'ArrowDown', shiftKey: true });
    const order = [...container.querySelectorAll('.todo-hash')].map(n => n.textContent?.trim());
    expect(order).toEqual(['c2', 'c3', 'c1']);
    expect(container.querySelector('.todo-item.selected .todo-hash')?.textContent?.trim()).toBe('c1');
  });

  it('dragging a squash row to position 0 demotes it back to "pick"', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 2);
    // First set row 1 to squash
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    await fireEvent.click(badges[1]);
    const opts = container.querySelectorAll<HTMLButtonElement>('.action-option');
    await fireEvent.click(Array.from(opts).find(o => o.textContent?.toLowerCase().includes('squash'))!);
    // Move it to position 0 via drag → guardFirstItem should reset to pick
    const items = container.querySelectorAll<HTMLDivElement>('.todo-item');
    await dragRow(items[1], items[0]);
    await fireEvent(window, new MouseEvent('pointerup'));
    await waitFor(() => {
      const firstBadge = container.querySelectorAll<HTMLButtonElement>('.action-badge')[0];
      expect(firstBadge.textContent?.toLowerCase()).toContain('pick');
    });
  });

  it('clicking outside closes the open action dropdown', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([commit({ hash: 'c1', subject: 'one' })]);
    await waitUntil(() => container.querySelector('.todo-item'));
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.action-badge')!);
    await waitUntil(() => container.querySelector('.action-dropdown'));
    // Window click closes the dropdown (registered in onMount)
    await fireEvent.click(window);
    await waitFor(() => {
      expect(container.querySelector('.action-dropdown')).toBeNull();
    });
  });
});

describe('InteractiveRebase — layout', () => {
  it('renders in a wider modal than the default 480px', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([commit({ hash: 'c1', subject: 'one' })]);
    await waitUntil(() => container.querySelector('.todo-item'));
    // The wide size is a class on the dialog (Modal's `wide`).
    expect(container.querySelector('.modal')!.classList.contains('modal--wide')).toBe(true);
  });
});

describe('InteractiveRebase — keyboard navigation', () => {
  it('selects the first row by default', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const items = container.querySelectorAll('.todo-item');
    expect(items[0].classList.contains('selected')).toBe(true);
    expect(items[1].classList.contains('selected')).toBe(false);
  });

  it('arrow keys move the selection down and up', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
      commit({ hash: 'c3', subject: 'three' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));

    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await waitFor(() => {
      expect(container.querySelectorAll('.todo-item')[1].classList.contains('selected')).toBe(true);
    });

    await fireEvent.keyDown(window, { key: 'ArrowUp' });
    await waitFor(() => {
      expect(container.querySelectorAll('.todo-item')[0].classList.contains('selected')).toBe(true);
    });
  });

  it('a letter key sets the action, but not with Ctrl/Cmd/Alt held (a shortcut)', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const badge = () => container.querySelectorAll<HTMLButtonElement>('.action-badge')[0].textContent?.toLowerCase();

    await fireEvent.keyDown(window, { key: 'r', metaKey: true });
    await fireEvent.keyDown(window, { key: 'd', ctrlKey: true });
    await fireEvent.keyDown(window, { key: 'e', altKey: true });
    expect(badge()).toContain('pick');

    await fireEvent.keyDown(window, { key: 'd' });
    expect(badge()).toContain('drop');
  });

  it('j / k do not move the selection', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    await fireEvent.keyDown(window, { key: 'j' });
    await fireEvent.keyDown(window, { key: 'k' });
    expect(container.querySelectorAll('.todo-item')[0].classList.contains('selected')).toBe(true);
  });

  it('arrow keys clamp the selection at the ends', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));

    // Up at the top stays on row 0.
    await fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(container.querySelectorAll('.todo-item')[0].classList.contains('selected')).toBe(true);

    // Down twice clamps at the last row.
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await waitFor(() => {
      expect(container.querySelectorAll('.todo-item')[1].classList.contains('selected')).toBe(true);
    });
  });

  it('action keys set the selected row\'s action', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    // Select row 1, then press 'd' for drop.
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await fireEvent.keyDown(window, { key: 'd' });
    await waitFor(() => {
      const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
      expect(badges[1].textContent?.toLowerCase()).toContain('drop');
    });
  });

  it('squash / fixup keys are ignored on the first row', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    // Row 0 is selected by default; 's' must not turn it into squash.
    await fireEvent.keyDown(window, { key: 's' });
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    expect(badges[0].textContent?.toLowerCase()).toContain('pick');
  });

  it('Shift+ArrowDown reorders the selected row down and selection follows', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelectorAll('.todo-item').length === 2);
    await fireEvent.keyDown(window, { key: 'ArrowDown', shiftKey: true });
    await waitFor(() => {
      const hashes = Array.from(container.querySelectorAll('.todo-hash')).map(h => h.textContent?.trim());
      expect(hashes).toEqual(['c2', 'c1']);
      // selection follows the moved row to index 1
      expect(container.querySelectorAll('.todo-item')[1].classList.contains('selected')).toBe(true);
    });
  });

  it('Ctrl+Enter starts the rebase when there are changes', async () => {
    const onClose = vi.fn();
    const { container } = render(InteractiveRebase, { ...baseProps, onClose });
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    // Make a change so the rebase is allowed to start.
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await fireEvent.keyDown(window, { key: 'd' });
    globalThis.__postedMessages = [];
    await fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    await answerDirty(false);
    await waitFor(() => {
      const req = globalThis.__postedMessages.find(
        (m) => (m.data as { type?: string }).type === 'interactiveRebase'
      );
      expect(req).toBeDefined();
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('does not start the rebase via Ctrl+Enter when nothing changed', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    globalThis.__postedMessages = [];
    await fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'interactiveRebase'
    );
    expect(req).toBeUndefined();
  });

  it('ignores action shortcuts while typing in a message textarea', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    // Turn row 1 into reword to get a textarea.
    const badges = container.querySelectorAll<HTMLButtonElement>('.action-badge');
    await fireEvent.click(badges[1]);
    const opts = container.querySelectorAll<HTMLButtonElement>('.action-option');
    await fireEvent.click(Array.from(opts).find(o => o.textContent?.toLowerCase().includes('reword'))!);
    const textarea = await waitUntil(() => container.querySelector<HTMLTextAreaElement>('.todo-message-input')!);
    // Pressing 'd' inside the textarea must not drop row 0.
    await fireEvent.keyDown(textarea, { key: 'd' });
    const firstBadge = container.querySelectorAll<HTMLButtonElement>('.action-badge')[0];
    expect(firstBadge.textContent?.toLowerCase()).toContain('pick');
  });
});

describe('InteractiveRebase — autosquash', () => {
  it('auto-arranges fixup! commits under their target on load (toggle on)', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'Add feature' }),
      commit({ hash: 'c2', subject: 'Unrelated work' }),
      commit({ hash: 'c3', subject: 'fixup! Add feature' }),
    ]);
    await waitFor(() => {
      // No click needed — the fixup! (c3) is arranged right under its target.
      const order = [...container.querySelectorAll('.todo-hash')].map(n => n.textContent);
      expect(order).toEqual(['c1', 'c3', 'c2']);
      const badges = [...container.querySelectorAll('.action-badge')].map(b => b.textContent?.toLowerCase());
      expect(badges[1]).toContain('fixup');
    });
    expect(container.querySelector<HTMLInputElement>('.autosquash-switch input')!.checked).toBe(true);
  });

  it('restores the original order when the autosquash toggle is turned off', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'Add feature' }),
      commit({ hash: 'c2', subject: 'Unrelated work' }),
      commit({ hash: 'c3', subject: 'fixup! Add feature' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));

    await fireEvent.click(container.querySelector<HTMLInputElement>('.autosquash-switch input')!);

    await waitFor(() => {
      const order = [...container.querySelectorAll('.todo-hash')].map(n => n.textContent);
      expect(order).toEqual(['c1', 'c2', 'c3']);
      const badges = [...container.querySelectorAll('.action-badge')].map(b => b.textContent?.toLowerCase());
      expect(badges.every(b => b?.includes('pick'))).toBe(true);
    });
  });

  it('keeps reordering on every toggle and leaves other controls responsive', async () => {
    // Regression: the squash-message effect read & wrote `todos`, so replacing
    // the list on each toggle spun into an update-depth loop that froze the
    // component — the toggle (a native checkbox) kept flipping while every
    // Svelte-handled button went dead. Toggle several times, then confirm a
    // move button still reorders.
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'Add feature' }),
      commit({ hash: 'c2', subject: 'Unrelated work' }),
      commit({ hash: 'c3', subject: 'fixup! Add feature' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    const sw = () => container.querySelector<HTMLInputElement>('.autosquash-switch input')!;
    const order = () => [...container.querySelectorAll('.todo-hash')].map(n => n.textContent);

    // Loads with autosquash on (fixup grouped under its target).
    await waitFor(() => expect(order()).toEqual(['c1', 'c3', 'c2']));

    // Toggle off → on → off → on; each flip must re-arrange, not freeze.
    for (const expected of [['c1', 'c2', 'c3'], ['c1', 'c3', 'c2'], ['c1', 'c2', 'c3'], ['c1', 'c3', 'c2']]) {
      await fireEvent.click(sw());
      await waitFor(() => expect(order()).toEqual(expected));
    }

    // A non-native control still works after all that toggling (not frozen).
    // Currently arranged c1,c3,c2 with c2 last; move c2 up.
    await fireEvent.mouseDown(container.querySelectorAll<HTMLElement>('.todo-item')[2]); // select last row
    await fireEvent.keyDown(window, { key: 'ArrowUp', shiftKey: true });
    await waitFor(() => expect(order()).toEqual(['c1', 'c2', 'c3']));
  });

  it('uses an amend! commit\'s message for its target, like git fixup -C (issue #62)', async () => {
    // Regression: the squash-group effect rebuilt the target's message from
    // its own text, so the amend! message never reached the rebase.
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'Add feature' }),
      commit({ hash: 'c2', subject: 'Unrelated work' }),
      commit({ hash: 'c3', subject: 'amend! Add feature', body: 'Add better feature\n\nWith details' }),
    ]);
    await waitFor(() => {
      const order = [...container.querySelectorAll('.todo-hash')].map(n => n.textContent);
      expect(order).toEqual(['c1', 'c3', 'c2']);
    });
    expect(container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('Add better feature\n\nWith details');

    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    await answerDirty(false);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'interactiveRebase'
    );
    const todos = (req!.data as { payload: { todos: Array<{ action: string; hash: string; message?: string }> } }).payload.todos;
    expect(todos.map(t => `${t.action}:${t.hash}`)).toEqual(['pick:c1', 'fixup:c3', 'pick:c2']);
    expect(todos[0].message).toBe('Add better feature\n\nWith details');
  });

  it('keeps a squash! message after an amend! in the same group', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'Add feature' }),
      commit({ hash: 'c2', subject: 'amend! Add feature', body: 'Add better feature' }),
      commit({ hash: 'c3', subject: 'squash! Add feature', body: 'Extra notes' }),
    ]);
    await waitUntil(() => container.querySelector('textarea'));
    expect(container.querySelector<HTMLTextAreaElement>('textarea')!.value)
      .toBe('Add better feature\n\nExtra notes');
  });

  it('hides the toggle and keeps order when there are no fixup!/squash! commits', async () => {
    const { container } = render(InteractiveRebase, baseProps);
    await deliverCommits([
      commit({ hash: 'c1', subject: 'Add feature' }),
      commit({ hash: 'c2', subject: 'Add tests' }),
    ]);
    await waitUntil(() => container.querySelector('.todo-item'));
    expect(container.querySelector('.autosquash-row')).toBeNull();
    const order = [...container.querySelectorAll('.todo-hash')].map(n => n.textContent);
    expect(order).toEqual(['c1', 'c2']);
  });
});

describe('InteractiveRebase - uncommitted changes (#131)', () => {
  /** Renders the editor with two commits, answers the mount dirty check, and
   *  drops the second commit so Start is enabled. */
  async function setup(dirtyOnMount: boolean, onClose = vi.fn()) {
    const r = render(InteractiveRebase, { ...baseProps, onClose });
    await deliverCommits([
      commit({ hash: 'c1', subject: 'one' }),
      commit({ hash: 'c2', subject: 'two' }),
    ]);
    await waitUntil(() => r.container.querySelector('.todo-item'));
    await answerDirty(dirtyOnMount);
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await fireEvent.keyDown(window, { key: 'd' });
    globalThis.__postedMessages = [];
    return { ...r, onClose };
  }
  const checkbox = (c: HTMLElement) => c.querySelector<HTMLInputElement>('.modal-checkbox input[type="checkbox"]');
  const warning = (c: HTMLElement) => c.querySelector('.modal-footer .modal-warning:not(.modal-warning--danger)');
  const startBtn = (c: HTMLElement) => c.querySelector<HTMLButtonElement>('button.primary')!;

  it('checks for uncommitted changes on mount', () => {
    render(InteractiveRebase, baseProps);
    expect(globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'checkDirty')).toBe(true);
  });

  it('dirty on mount: shows the autostash option checked and the autostash notice', async () => {
    const { container } = await setup(true);
    expect(checkbox(container)).not.toBeNull();
    expect(checkbox(container)!.checked).toBe(true);
    expect(container.querySelector('.modal-flag-badge')?.textContent).toBe('--autostash');
    expect(warning(container)?.textContent).toContain('stashed before the rebase');
    expect(startBtn(container).disabled).toBe(false);
  });

  it('clean on mount: no option and no warning', async () => {
    const { container } = await setup(false);
    expect(checkbox(container)).toBeNull();
    expect(warning(container)).toBeNull();
  });

  it('dirty with autostash unchecked: warning switches and Start is disabled', async () => {
    const { container } = await setup(true);
    await fireEvent.click(checkbox(container)!);
    expect(warning(container)?.textContent).toContain('Commit or stash them');
    expect(startBtn(container).disabled).toBe(true);
  });

  it('Ctrl+Enter does not start while dirty with autostash unchecked', async () => {
    const { container, onClose } = await setup(true);
    await fireEvent.click(checkbox(container)!);
    await fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    await answerDirty(true);
    expect(rebaseRequest()).toBeUndefined();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('dirty with autostash checked: Start posts autostash: true and closes', async () => {
    const { container, onClose } = await setup(true);
    await fireEvent.click(startBtn(container));
    await answerDirty(true);
    await waitFor(() => expect(rebaseRequest()).toBeDefined());
    expect(rebaseRequest()!.data.payload.autostash).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });

  it('a logData refresh re-checks: changes gone hides the option and enables Start', async () => {
    const { container } = await setup(true);
    await fireEvent.click(checkbox(container)!);
    expect(startBtn(container).disabled).toBe(true);
    globalThis.__postedMessages = [];
    postFromHost('logData', { commits: [], hasMore: false, currentLimit: 100 });
    await answerDirty(false);
    expect(checkbox(container)).toBeNull();
    expect(warning(container)).toBeNull();
    expect(startBtn(container).disabled).toBe(false);
  });

  it('a fullRefresh (external commit/stash) re-checks too', async () => {
    const { container } = await setup(true);
    await fireEvent.click(checkbox(container)!);
    globalThis.__postedMessages = [];
    postFromHost('fullRefresh', { logData: { commits: [], hasMore: false, currentLimit: 100 }, branchData: { branches: [], tags: [], remotes: [], stashes: [], worktrees: [], head: { detached: false, hash: '' } } });
    await answerDirty(false);
    expect(warning(container)).toBeNull();
    expect(startBtn(container).disabled).toBe(false);
  });

  it('dirty on mount but clean at Start: posts without autostash', async () => {
    const { container, onClose } = await setup(true);
    await fireEvent.click(startBtn(container));
    await answerDirty(false);
    await waitFor(() => expect(rebaseRequest()).toBeDefined());
    expect(rebaseRequest()!.data.payload.autostash).toBeUndefined();
    expect(onClose).toHaveBeenCalled();
  });

  it('clean on mount but dirty at Start: posts with autostash (checked by default)', async () => {
    const { container } = await setup(false);
    await fireEvent.click(startBtn(container));
    await answerDirty(true);
    await waitFor(() => expect(rebaseRequest()).toBeDefined());
    expect(rebaseRequest()!.data.payload.autostash).toBe(true);
  });

  it('a failed dirty check at Start does not block the rebase', async () => {
    const { container, onClose } = await setup(false);
    vi.useFakeTimers();
    try {
      await fireEvent.click(startBtn(container));
      await vi.advanceTimersByTimeAsync(31_000);
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(rebaseRequest()).toBeDefined());
    expect(onClose).toHaveBeenCalled();
  });

  it('does not start when cancelled while the last dirty check runs', async () => {
    const { container, unmount } = await setup(false);
    await fireEvent.click(startBtn(container));
    unmount();
    await answerDirty(false);
    expect(rebaseRequest()).toBeUndefined();
  });

  it('double-clicking Start posts interactiveRebase once', async () => {
    const { container } = await setup(false);
    await fireEvent.click(startBtn(container));
    await fireEvent.click(startBtn(container));
    await answerDirty(false);
    await waitFor(() => expect(rebaseRequest()).toBeDefined());
    const count = globalThis.__postedMessages.filter(m => (m.data as { type?: string }).type === 'interactiveRebase').length;
    expect(count).toBe(1);
  });
});
