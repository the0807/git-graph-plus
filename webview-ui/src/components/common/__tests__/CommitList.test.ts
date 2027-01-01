import { describe, it, expect, afterEach, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import CommitList from '../CommitList.svelte';
import { dateFormatStore } from '../../../lib/stores/date-format.svelte';

afterEach(() => { dateFormatStore.set({ type: 'absolute', pattern: '', locale: '', source: 'author' }); });

describe('CommitList', () => {
  it('renders each commit in the given order with short SHA and subject', () => {
    const { container } = render(CommitList, { commits: [
      { hash: 'bbbbbbb2', abbreviatedHash: 'bbbbbbb', subject: 'Test search' },
      { hash: 'aaaaaaa1', abbreviatedHash: 'aaaaaaa', subject: 'Add search' },
    ] });
    const rows = Array.from(container.querySelectorAll('.commit-list-row'));
    expect(rows.map(r => r.querySelector('.commit-list-hash')!.textContent)).toEqual(['bbbbbbb', 'aaaaaaa']);
    expect(rows.map(r => r.querySelector('.commit-list-subject')!.textContent)).toEqual(['Test search', 'Add search']);
    expect(container.querySelector('.commit-meta')).toBeNull();
  });

  it('puts its label in a block above the list, so the two don\'t touch', () => {
    const { container } = render(CommitList, { commits: [{ hash: 'a1', abbreviatedHash: 'a1', subject: 's' }], label: 'Commits to push' });
    const label = container.querySelector('.modal-field-label')!;
    expect(label.tagName).toBe('DIV');
    expect(label.textContent).toBe('Commits to push');
    expect(label.nextElementSibling?.classList.contains('modal-list')).toBe(true);
  });

  it('says beside its label how many there are, unless it is one', () => {
    const one = { hash: 'a1', abbreviatedHash: 'a1', subject: 's' };
    const count = (props: { commits: typeof one[]; total?: number }) =>
      render(CommitList, { ...props, label: 'L' }).container.querySelector('.count-pill')?.textContent;
    expect([count({ commits: [one] }), count({ commits: [one, { ...one, hash: 'b2' }] }), count({ commits: [one], total: 1240 })]).toEqual([undefined, '2', '1,240']);
  });

  it('shows the author\'s email on hover, like the graph', () => {
    vi.useFakeTimers();
    try {
      const { container } = render(CommitList, { commits: [{ hash: 'a1', abbreviatedHash: 'a1', subject: 's', author: 'Alice', authorEmail: 'alice@example.com' }] });
      const author = container.querySelector('.commit-meta-author')!;
      expect(author.textContent).toBe('Alice');
      author.dispatchEvent(new MouseEvent('mouseenter', { clientX: 10, clientY: 10, bubbles: true }));
      vi.advanceTimersByTime(500);
      expect(document.body.querySelector('.vsg-tooltip')?.textContent).toBe('Alice <alice@example.com>');
    } finally {
      vi.useRealTimers();
      document.body.innerHTML = '';
    }
  });

  it('shows no label without one', () => {
    const { container } = render(CommitList, { commits: [{ hash: 'a1', abbreviatedHash: 'a1', subject: 's' }] });
    expect(container.querySelector('.modal-field-label')).toBeNull();
  });

  it('shows author and the date formatted per the date settings', () => {
    dateFormatStore.set({ type: 'absolute', pattern: 'YYYY-MM-DD', locale: 'en', source: 'author' });
    const { container } = render(CommitList, { commits: [
      { hash: 'aaaaaaa1', abbreviatedHash: 'aaaaaaa', subject: 'Add search', author: 'Kim', date: '2026-03-04T10:00:00Z' },
    ] });
    expect(container.querySelector('.commit-meta-author')!.textContent).toBe('Kim');
    expect(container.querySelector('.commit-meta-date')!.textContent).toBe('2026-03-04');
  });
});
