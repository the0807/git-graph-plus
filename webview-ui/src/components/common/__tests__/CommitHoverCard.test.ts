import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import CommitHoverCard from '../CommitHoverCard.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { graphColorsStore } from '../../../lib/stores/graph-colors.svelte';
import { DEFAULT_GRAPH_COLORS } from '../../../lib/utils/graph-color';
import { REF_COLORS } from '../../../lib/ref-badge';
import type { Commit } from '../../../lib/types';

const commit: Commit = {
  hash: 'abcdef1234567890',
  abbreviatedHash: 'abcdef1',
  author: { name: 'Alice', email: 'alice@example.com', date: '2024-01-15T10:00:00Z' },
  committer: { name: 'Alice', email: 'alice@example.com', date: '2024-01-15T10:00:00Z' },
  subject: 'fix: thing',
  body: '',
  parents: [],
  refs: [],
};

describe('CommitHoverCard', () => {
  it('renders author name, email and short hash', () => {
    const { container } = render(CommitHoverCard, { commit, x: 100, y: 100, onClose: vi.fn() });
    expect(container.querySelector('.author-name')?.textContent).toBe('Alice');
    expect(container.querySelector('.author-email')?.textContent).toContain('alice@example.com');
    expect(container.querySelector('.commit-hash')?.textContent).toBe('abcdef1');
  });

  it('renders the commit subject', () => {
    const { container } = render(CommitHoverCard, { commit, x: 0, y: 0, onClose: vi.fn() });
    expect(container.querySelector('.commit-subject')?.textContent).toBe('fix: thing');
  });

  it('comes up from the pointer where it has no room below', async () => {
    const { container } = render(CommitHoverCard, { commit, x: 100, y: 100, onClose: vi.fn() });
    const card = container.querySelector('.commit-hover-card')!;
    expect(card.classList).not.toContain('motion-up');
    const low = render(CommitHoverCard, { commit, x: 100, y: window.innerHeight, onClose: vi.fn() });
    await tick();
    expect(low.container.querySelector('.commit-hover-card')!.classList).toContain('motion-up');
  });

  it('uses inline style with the provided coordinates', () => {
    const { container } = render(CommitHoverCard, { commit, x: 100, y: 100, onClose: vi.fn() });
    const card = container.querySelector<HTMLDivElement>('.commit-hover-card')!;
    expect(card.style.left).toMatch(/px$/);
    expect(card.style.top).toMatch(/px$/);
  });

  it('mouseleave fires onClose', async () => {
    const onClose = vi.fn();
    const { container } = render(CommitHoverCard, { commit, x: 50, y: 50, onClose });
    await fireEvent.mouseLeave(container.querySelector<HTMLDivElement>('.commit-hover-card')!);
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the relative date next to the full date', () => {
    const { container } = render(CommitHoverCard, { commit, x: 0, y: 0, onClose: vi.fn() });
    expect(container.querySelector('.commit-relative')?.textContent?.trim().length).toBeGreaterThan(0);
  });

  it('shows the message body below the subject, and nothing when it is empty', () => {
    const { container } = render(CommitHoverCard, {
      commit: { ...commit, body: 'Explain why.\n\nSigned-off-by: Alice' }, x: 0, y: 0, onClose: vi.fn(),
    });
    expect(container.querySelector('.commit-body')?.textContent).toContain('Explain why.');
    const empty = render(CommitHoverCard, { commit, x: 0, y: 0, onClose: vi.fn() });
    expect(empty.container.querySelector('.commit-body')).toBeNull();
  });

  it('shows refs like the details panel (no stash/working dir/remote HEAD), capped with a +N count', () => {
    const refs: Commit['refs'] = [
      { type: 'tag', name: 'v1.0' },
      { type: 'remote-branch', name: 'main', remote: 'origin' },
      { type: 'remote-branch', name: 'HEAD', remote: 'origin' },
      { type: 'head', name: 'main' },
      { type: 'stash', name: 'stash@{0}' },
      { type: 'branch', name: 'b1' },
      { type: 'branch', name: 'b2' },
    ] as Commit['refs'];
    const { container } = render(CommitHoverCard, { commit: { ...commit, refs }, x: 0, y: 0, onClose: vi.fn() });
    const names = [...container.querySelectorAll('.ref-badge .ref-name')].map(e => e.textContent);
    expect(names).toEqual(['main', 'b1', 'b2', 'origin/main']);
    expect(container.querySelector('.ref-more')?.textContent).toBe('+1');
  });

  it("colors branch badges in the commit's graph lane, and tags in their own color", () => {
    const refs: Commit['refs'] = [{ type: 'branch', name: 'main' }, { type: 'tag', name: 'v1.0' }];
    const badgeColors = (c: Commit) => {
      const { container } = render(CommitHoverCard, { commit: c, x: 0, y: 0, onClose: vi.fn() });
      return [...container.querySelectorAll<HTMLElement>('.ref-badge')].map(e => e.style.getPropertyValue('--badge-color'));
    };
    graphColorsStore.set(['#e6194b', '#38a745']);
    commitStore.setData({
      commits: [{ ...commit, refs }],
      dots: [{ center: { x: 0, y: 0 }, color: 1, type: 'default' }],
    });
    try {
      expect(badgeColors({ ...commit, refs })).toEqual(['#38a745', REF_COLORS.tag]);
      // A commit outside the loaded log keeps the plain branch color.
      expect(badgeColors({ ...commit, hash: 'other', refs })).toEqual([REF_COLORS.branch, REF_COLORS.tag]);
    } finally {
      commitStore.setData({ commits: [] });
      graphColorsStore.set([...DEFAULT_GRAPH_COLORS]);
    }
  });
});
