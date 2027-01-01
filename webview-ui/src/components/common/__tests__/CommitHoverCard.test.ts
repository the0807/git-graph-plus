import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import CommitHoverCard from '../CommitHoverCard.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { dateFormatStore } from '../../../lib/stores/date-format.svelte';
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
const at = new DOMRect(100, 100, 50, 16);

describe('CommitHoverCard', () => {
  it('renders author name, email and short hash', () => {
    const { container } = render(CommitHoverCard, { commit, at, onClose: vi.fn() });
    expect(container.querySelector('.author-name')?.textContent).toBe('Alice');
    expect(container.querySelector('.author-email')?.textContent).toContain('alice@example.com');
    expect(container.querySelector('.commit-hash')?.textContent).toBe('abcdef1');
  });

  it('renders the commit subject', () => {
    const { container } = render(CommitHoverCard, { commit, at, onClose: vi.fn() });
    expect(container.querySelector('.commit-subject')?.textContent).toBe('fix: thing');
  });

  it('shows a Markdown message as the details panel does, and another one as written', () => {
    const show = (subject: string, body: string) => {
      const { container } = render(CommitHoverCard, { commit: { ...commit, subject, body }, at, onClose: vi.fn() });
      return [container.querySelector('.commit-subject')!, container.querySelector('.commit-body')!];
    };
    const [subject, body] = show('# Rework `x`', '### Why\n\nIt is **slow**');
    expect([subject.textContent, body.textContent]).toEqual(['Rework x', 'Why\nIt is slow']);
    expect([body.querySelector('.heading')?.textContent, body.querySelector('strong')?.textContent]).toEqual(['Why', 'slow']);
    expect(show('fix: a_b_c', 'one\n\ntwo').map(el => el.textContent)).toEqual(['fix: a_b_c', 'one\n\ntwo']);
  });

  it('sits under the hash, over it with no room below, and inside the window', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 200));
    const place = async (left: number, top: number) => {
      const { container } = render(CommitHoverCard, { commit, at: new DOMRect(left, top, 50, 16), onClose: vi.fn() });
      await tick();
      const card = container.querySelector<HTMLElement>('.commit-hover-card')!;
      return [card.style.left, card.style.top, card.classList.contains('motion-up')];
    };
    const { innerWidth, innerHeight } = window;
    expect(await place(100, 100)).toEqual(['100px', '122px', false]);
    expect(await place(100, innerHeight - 50)).toEqual(['100px', `${innerHeight - 256}px`, true]);
    expect(await place(innerWidth - 60, 100)).toEqual([`${innerWidth - 310}px`, '122px', false]);
    vi.restoreAllMocks();
  });

  it('mouseleave fires onClose', async () => {
    const onClose = vi.fn();
    const { container } = render(CommitHoverCard, { commit, at, onClose });
    await fireEvent.mouseLeave(container.querySelector<HTMLDivElement>('.commit-hover-card')!);
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the relative date before the full date', () => {
    const { container } = render(CommitHoverCard, { commit, at, onClose: vi.fn() });
    expect(container.querySelector('.commit-date')?.textContent).toBe(dateFormatStore.relativeAndLong(commit.author.date));
  });

  it('shows the committer date when the user picked it', () => {
    dateFormatStore.set({ type: 'absolute', pattern: '', locale: '', source: 'committer' });
    const date = '2024-03-04T10:00:00Z';
    const { container } = render(CommitHoverCard, { commit: { ...commit, committer: { ...commit.committer, date } }, at, onClose: vi.fn() });
    expect(container.querySelector('.commit-date')?.textContent).toBe(dateFormatStore.relativeAndLong(date));
  });

  it('shows the message body below the subject, and nothing when it is empty', () => {
    const { container } = render(CommitHoverCard, {
      commit: { ...commit, body: 'Explain why.\n\nSigned-off-by: Alice' }, at, onClose: vi.fn(),
    });
    expect(container.querySelector('.commit-body')?.textContent).toContain('Explain why.');
    const empty = render(CommitHoverCard, { commit, at, onClose: vi.fn() });
    expect(empty.container.querySelector('.commit-body')).toBeNull();
  });

  it('shows refs without the stash and the remote HEAD, capped with a +N count', () => {
    const refs: Commit['refs'] = [
      { type: 'tag', name: 'v1.0' },
      { type: 'remote-branch', name: 'main', remote: 'origin' },
      { type: 'remote-branch', name: 'HEAD', remote: 'origin' },
      { type: 'head', name: 'main' },
      { type: 'stash', name: 'stash@{0}' },
      { type: 'branch', name: 'b1' },
      { type: 'branch', name: 'b2' },
    ] as Commit['refs'];
    const { container } = render(CommitHoverCard, { commit: { ...commit, refs }, at, onClose: vi.fn() });
    const names = [...container.querySelectorAll('.ref-badge .ref-name')].map(e => e.textContent);
    expect(names).toEqual(['main', 'b1', 'b2', 'origin/main']);
    expect(container.querySelector('.ref-more')?.textContent).toBe('+1');
  });

  it('shows an upstream on the same commit as a cloud on its branch, which leaves room for the tag', () => {
    const branch = { ahead: 0, behind: 0, hash: 'abcdef1' };
    branchStore.branches = [
      { ...branch, name: 'main', current: true, upstream: 'origin/main' },
      { ...branch, name: 'develop', current: false, upstream: 'origin/develop' },
    ];
    const refs: Commit['refs'] = [
      { type: 'head', name: 'main' },
      { type: 'branch', name: 'develop' },
      { type: 'remote-branch', name: 'main', remote: 'origin' },
      { type: 'remote-branch', name: 'develop', remote: 'origin' },
      { type: 'tag', name: 'v1.0' },
    ];
    try {
      const { container } = render(CommitHoverCard, { commit: { ...commit, refs }, at, onClose: vi.fn() });
      const badges = [...container.querySelectorAll('.ref-badge')].map(badge => [
        badge.querySelector('.ref-name')?.textContent,
        ...[...badge.querySelectorAll('.codicon')].map(icon => icon.classList[1]),
      ]);
      expect(badges).toEqual([
        ['main', 'codicon-check', 'codicon-cloud'],
        ['develop', 'codicon-git-branch', 'codicon-cloud'],
        ['v1.0', 'codicon-tag'],
      ]);
      expect(container.querySelector('.ref-more')).toBeNull();
    } finally {
      branchStore.branches = [];
    }
  });

  it("colors branch badges in the commit's graph lane, and tags in their own color", () => {
    const refs: Commit['refs'] = [{ type: 'branch', name: 'main' }, { type: 'tag', name: 'v1.0' }];
    const badgeColors = (c: Commit) => {
      const { container } = render(CommitHoverCard, { commit: c, at, onClose: vi.fn() });
      return [...container.querySelectorAll<HTMLElement>('.ref-badge')].map(e => e.style.getPropertyValue('--badge-color'));
    };
    graphColorsStore.set(['#e6194b', '#38a745']);
    commitStore.setData({
      commits: [{ ...commit, refs }],
      dots: { x: [0], color: [1], marks: {} },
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
