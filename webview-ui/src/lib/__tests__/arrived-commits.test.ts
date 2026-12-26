import { describe, expect, it } from 'vitest';
import { UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';
import { arrivedCommits } from '../arrived-commits';

const arrived = (before: string[], next: (string | { hash: string; unreachable: boolean })[]) =>
  arrivedCommits(hash => before.includes(hash), next.map(c => (typeof c === 'string' ? { hash: c } : c)));

describe('arrivedCommits', () => {
  it.each([
    ['a new commit on top', ['a', 'b'], ['new', 'a', 'b'], ['new']],
    ['one drawn between others, as a fetched branch is', ['a', 'b'], ['a', 'new', 'b'], ['new']],
    ['none for Load more', ['a', 'b'], ['a', 'b', 'c', 'd'], []],
    ['none that a reset let into the window', ['a', 'b'], ['b', 'c'], []],
    ['none in another repository', ['a', 'b'], ['x', 'y'], []],
    ['none in an empty log', ['a'], [], []],
    ['never the uncommitted row', [UNCOMMITTED_HASH, 'a'], [UNCOMMITTED_HASH, 'x'], []],
    ['a first uncommitted row neither', ['a'], [UNCOMMITTED_HASH, 'a'], []],
  ])('%s', (_name, before, next, expected) => {
    expect(arrived(before, next)).toEqual(expected);
  });

  it('leaves out reflog-only commits', () => {
    expect(arrived(['a'], [{ hash: 'old', unreachable: true }, 'new', 'a'])).toEqual(['new']);
  });
});
