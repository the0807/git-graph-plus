import { describe, it, expect } from 'vitest';
import { buildSearchHaystacks, matchSearch, carryCurrentResult } from '../commit-search';
import type { Commit } from '../types';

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

describe('matchSearch', () => {
  const haystacks = buildSearchHaystacks([
    commit({ hash: 'h1', subject: 'Fix Login bug' }),
    commit({ hash: 'h2', subject: 's', refs: [{ type: 'remote-branch', name: 'main', remote: 'origin' }] }),
    commit({ hash: 'h3', subject: 's', refs: [{ type: 'head', name: 'dev' }] }),
    commit({ hash: 'h4', subject: 's', refs: [{ type: 'stash', name: 'stash@{0}' }] }),
  ]);

  it('matches case-insensitively, in graph order', () => {
    expect(matchSearch(haystacks, '  login ')).toEqual(['h1']);
    expect(matchSearch(haystacks, 'H')).toEqual(['h1', 'h2', 'h3', 'h4']);
  });

  it('finds a remote branch by its full name and the checked-out commit by HEAD', () => {
    expect(matchSearch(haystacks, 'origin/main')).toEqual(['h2']);
    expect(matchSearch(haystacks, 'head')).toEqual(['h3']);
  });

  it('leaves stash names out and matches nothing for a blank query', () => {
    expect(matchSearch(haystacks, 'stash@')).toEqual([]);
    expect(matchSearch(haystacks, '   ')).toEqual([]);
  });
});

describe('carryCurrentResult', () => {
  it('follows the current result to its new index', () => {
    expect(carryCurrentResult(['a', 'b', 'c'], 1, ['new', 'a', 'b', 'c'])).toBe(2);
  });

  it('is -1 when the current result no longer matches or there was none', () => {
    expect(carryCurrentResult(['a', 'b'], 1, ['a'])).toBe(-1);
    expect(carryCurrentResult(['a'], -1, ['a'])).toBe(-1);
  });
});
