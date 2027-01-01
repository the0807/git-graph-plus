import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { describe, expect, it } from 'vitest';
import { dateFormatStore } from '../../../lib/stores/date-format.svelte';
import CommitMetaCells from '../CommitMetaCells.svelte';
import { makeCommit } from './CommitGraph.helpers';

describe('CommitMetaCells', () => {
  it('shows the date the user picked, at once when that changes', async () => {
    const format = { type: 'absolute', pattern: 'YYYY-MM', locale: 'en' } as const;
    dateFormatStore.set({ ...format, source: 'author' });
    const commit = makeCommit('h1', 'rebased');
    commit.author.date = '2024-01-15T12:00:00Z';
    commit.committer.date = '2024-02-15T12:00:00Z';
    const { container } = render(CommitMetaCells, { commit, statusWidth: 0, tabStop: false });
    const shown = () => container.querySelector('.col-date')?.textContent;
    expect(shown()).toBe('2024-01');
    dateFormatStore.set({ ...format, source: 'committer' });
    await tick();
    expect(shown()).toBe('2024-02');
  });
});
