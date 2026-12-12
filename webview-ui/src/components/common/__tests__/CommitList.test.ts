import { describe, it, expect, afterEach } from 'vitest';
import { render } from '@testing-library/svelte';
import CommitList from '../CommitList.svelte';
import { dateFormatStore } from '../../../lib/stores/date-format.svelte';

afterEach(() => { dateFormatStore.set({ type: 'absolute', format: 'default', pattern: '', locale: '' }); });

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

  it('shows author and the date formatted per the date settings', () => {
    dateFormatStore.set({ type: 'absolute', format: 'custom', pattern: 'YYYY-MM-DD', locale: 'en' });
    const { container } = render(CommitList, { commits: [
      { hash: 'aaaaaaa1', abbreviatedHash: 'aaaaaaa', subject: 'Add search', author: 'Kim', date: '2026-03-04T10:00:00Z' },
    ] });
    expect(container.querySelector('.commit-meta-author')!.textContent).toBe('Kim');
    expect(container.querySelector('.commit-meta-date')!.textContent).toBe('2026-03-04');
  });
});
