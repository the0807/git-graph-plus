import { describe, it, expect, beforeEach } from 'vitest';
import { commitStore } from '../../stores/commits.svelte';
import { dateFormatStore } from '../../stores/date-format.svelte';
import { commitListItem, commitRow, toCommitListItem } from '../commit-list-item';
import type { Commit, CommitGraphData } from '../../types';

const FULL = 'abcdef1234567890abcdef1234567890abcdef12';

function data(): CommitGraphData {
  const c: Commit = {
    hash: FULL,
    abbreviatedHash: 'abcdef1',
    author: { name: 'Kim', email: 'k@x.com', date: '2026-03-04T10:00:00Z' },
    committer: { name: 'Kim', email: 'k@x.com', date: '2026-03-04T10:00:00Z' },
    subject: 'Fix login redirect',
    body: '',
    parents: [],
    refs: [],
  };
  return {
    commits: [c],
    links: [],
    dots: { x: [0], color: [0], marks: {} },
    commitLeftMargin: [24],
    hasMore: false,
    currentLimit: 1000,
  };
}

describe('toCommitListItem', () => {
  it('takes the author\'s name and date for the row', () => {
    expect(toCommitListItem(data().commits[0])).toEqual({
      hash: FULL, abbreviatedHash: 'abcdef1', subject: 'Fix login redirect', author: 'Kim', authorEmail: 'k@x.com', date: '2026-03-04T10:00:00Z',
    });
  });

  it('has the committer date when the user picked it', () => {
    const commit = data().commits[0];
    commit.committer.date = '2026-05-06T10:00:00Z';
    dateFormatStore.set({ type: 'absolute', pattern: '', locale: '', source: 'committer' });
    expect(toCommitListItem(commit).date).toBe('2026-05-06T10:00:00Z');
  });
});

describe('commitListItem', () => {
  beforeEach(() => { commitStore.setData(data()); });

  it('builds the row for a loaded commit by full or abbreviated hash', () => {
    const expected = { hash: FULL, abbreviatedHash: 'abcdef1', subject: 'Fix login redirect', author: 'Kim', authorEmail: 'k@x.com', date: '2026-03-04T10:00:00Z' };
    expect(commitListItem(FULL)).toEqual(expected);
    expect(commitListItem('abcdef1')).toEqual(expected);
  });

  it('returns null for a branch name or a commit that is not loaded', () => {
    expect(commitListItem('main')).toBeNull();
    expect(commitListItem('1234567')).toBeNull();
  });
});

describe('commitRow', () => {
  beforeEach(() => { commitStore.setData(data()); });

  it('is the loaded commit\'s full row, author email included, or just the hash', () => {
    expect(commitRow(FULL)).toMatchObject({ subject: 'Fix login redirect', authorEmail: 'k@x.com' });
    const other = '1234567890abcdef1234567890abcdef12345678';
    expect(commitRow(other)).toEqual({ hash: other, abbreviatedHash: '1234567', subject: '' });
  });
});
