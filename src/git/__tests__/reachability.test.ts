import { describe, it, expect } from 'vitest';
import { markUnreachable } from '../reachability';
import type { Commit, Ref } from '../types';

function c(hash: string, parents: string[] = [], refs: Ref[] = []): Commit {
  const person = { name: '', email: '', date: '' };
  return { hash, abbreviatedHash: hash, author: person, committer: person, subject: hash, body: '', parents, refs };
}

const flagged = (commits: Commit[]) => commits.filter(x => x.unreachable).map(x => x.hash);

describe('markUnreachable', () => {
  it('leaves commits reachable from a branch unmarked', () => {
    const commits = [c('b', ['a'], [{ type: 'branch', name: 'main' }]), c('a')];
    markUnreachable(commits);
    expect(flagged(commits)).toEqual([]);
  });

  it('marks a reflog-only commit and its private ancestry, but not the shared base', () => {
    // main: m2 -> m1 -> base ; dangling: d2 -> d1 -> base
    const commits = [
      c('m2', ['m1'], [{ type: 'head', name: 'main' }]),
      c('d2', ['d1']),
      c('m1', ['base']),
      c('d1', ['base']),
      c('base'),
    ];
    markUnreachable(commits);
    expect(flagged(commits)).toEqual(['d2', 'd1']);
  });

  it('treats remote branches, tags, detached HEAD and stash rows as roots', () => {
    const commits = [
      c('r', ['x'], [{ type: 'remote-branch', name: 'origin/main', remote: 'origin' }]),
      c('t', [], [{ type: 'tag', name: 'v1' }]),
      c('h', [], [{ type: 'head', name: 'HEAD' }]),
      c('s', ['sb'], [{ type: 'stash', name: 'stash@{0}' }]),
      c('x'),
      c('sb'),
    ];
    markUnreachable(commits);
    expect(flagged(commits)).toEqual([]);
  });

  it('never marks the uncommitted summary row', () => {
    const commits = [c('UNCOMMITTED'), c('a', [], [{ type: 'branch', name: 'main' }])];
    markUnreachable(commits);
    expect(flagged(commits)).toEqual([]);
  });
});
