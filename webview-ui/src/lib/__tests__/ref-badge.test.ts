import { LOCAL_SOURCE } from '../../../../src/git/source-filter';
import { describe, it, expect } from 'vitest';
import { REF_COLORS, detailRefBadges, graphRefBadges, isWorktreeRef, refBadgeColor, refBadgeIcons, refKey, refLabel } from '../ref-badge';
import type { Ref } from '../types';

const ref = (type: Ref['type'], name: string, remote = ''): Ref =>
  (type === 'remote-branch' ? { type, name, remote } : { type, name });

it('refKey stays the same for a branch as it is checked out, and tells the kinds apart', () => {
  expect(refKey(ref('head', 'main'))).toBe(refKey(ref('branch', 'main')));
  expect(new Set([ref('branch', 'v1'), ref('tag', 'v1'), ref('remote-branch', 'v1', 'origin')].map(refKey)).size).toBe(3);
});

describe('refLabel', () => {
  it('prefixes a remote branch with its remote', () => {
    expect(refLabel(ref('remote-branch', 'main', 'origin'))).toBe('origin/main');
    expect(refLabel(ref('branch', 'feat/a'))).toBe('feat/a');
  });
});

describe('refBadgeIcons', () => {
  it('names the kind of every ref, with the check mark first on the current branch', () => {
    const kinds = [ref('branch', 'a'), ref('head', 'a'), ref('remote-branch', 'a', 'origin'), ref('tag', 'v1'), ref('stash', 'stash@{0}')];
    expect(kinds.map(r => refBadgeIcons(r, false))).toEqual([['git-branch'], ['check'], ['cloud'], ['tag'], ['archive']]);
    expect(kinds.slice(0, 2).map(r => refBadgeIcons(r, true))).toEqual([['worktree'], ['check', 'worktree']]);
  });
});

describe('isWorktreeRef', () => {
  const wt = new Set(['feat']);
  it('matches a local branch or HEAD checked out in a linked worktree', () => {
    expect(isWorktreeRef(ref('branch', 'feat'), wt)).toBe(true);
    expect(isWorktreeRef(ref('head', 'feat'), wt)).toBe(true);
  });
  it('ignores a tag or remote branch of the same name', () => {
    expect(isWorktreeRef(ref('tag', 'feat'), wt)).toBe(false);
    expect(isWorktreeRef(ref('remote-branch', 'feat', 'origin'), wt)).toBe(false);
  });
});

describe('refBadgeColor', () => {
  it('colors tags, stashes and worktree branches the same everywhere', () => {
    expect(refBadgeColor(ref('tag', 'v1'), false, '#123')).toBe(REF_COLORS.tag);
    expect(refBadgeColor(ref('stash', 'stash@{0}'), false, '#123')).toBe(REF_COLORS.stash);
    expect(refBadgeColor(ref('branch', 'feat'), true, '#123')).toBe(REF_COLORS.worktree);
  });
  it('gives a branch its lane color, or the plain branch color without one', () => {
    expect(refBadgeColor(ref('branch', 'main'), false, '#123')).toBe('#123');
    expect(refBadgeColor(ref('branch', 'main'), false)).toBe(REF_COLORS.branch);
  });
});

describe('detailRefBadges', () => {
  it('drops stashes and <remote>/HEAD, then orders by kind and name', () => {
    const refs = [
      ref('tag', 'v1'), ref('remote-branch', 'main', 'origin'), ref('remote-branch', 'HEAD', 'origin'),
      ref('stash', 'stash@{0}'), ref('branch', 'b'), ref('branch', 'a'), ref('head', 'c'),
    ];
    expect(detailRefBadges(refs, () => undefined, new Set()).map(b => refLabel(b.ref))).toEqual(['c', 'a', 'b', 'origin/main', 'v1']);
  });

  it('shows an upstream on the same commit as a cloud on its branch', () => {
    const refs = [ref('head', 'main'), ref('remote-branch', 'main', 'origin'), ref('remote-branch', 'x', 'origin')];
    expect(detailRefBadges(refs, () => 'origin/main', new Set()).map(b => [refLabel(b.ref), b.cloudUpstream]))
      .toEqual([['main', 'origin/main'], ['origin/x', null]]);
  });
});

describe('graphRefBadges', () => {
  const local: Ref = { type: 'branch', name: 'main' };
  const head: Ref = { type: 'head', name: 'dev' };
  const tracked: Ref = { type: 'remote-branch', name: 'main', remote: 'origin' };
  const other: Ref = { type: 'remote-branch', name: 'main', remote: 'fork' };
  const tag: Ref = { type: 'tag', name: 'v1' };
  const upstreams: Record<string, string> = { main: 'origin/main' };
  const upstreamOf = (name: string) => upstreams[name];
  const badges = (refs: Ref[], filter: string[]) =>
    graphRefBadges(refs, filter, upstreamOf, new Set()).map(b => `${refLabel(b.ref)}${b.cloudUpstream ? ` (${b.cloudUpstream})` : ''}`);

  it('orders HEAD, branches, remote branches, tags and drops <remote>/HEAD', () => {
    const refs: Ref[] = [
      tag, other, { type: 'remote-branch', name: 'HEAD', remote: 'origin' }, local, head,
    ];
    expect(badges(refs, [])).toEqual(['dev', 'main', 'fork/main', 'v1']);
  });

  it('puts the default branch first among the branches, main where none is known, and the rest of each kind by name', () => {
    const remote = (name: string): Ref => ({ type: 'remote-branch', name, remote: 'origin' });
    const refs: Ref[] = [
      { type: 'tag', name: 'v2' }, tag, remote('main'), remote('a'), { type: 'branch', name: 'b' }, { type: 'branch', name: 'a' },
      { type: 'branch', name: 'develop' }, local, head,
    ];
    const order = (defaults: string[]) => graphRefBadges(refs, [], () => undefined, new Set(defaults)).map(b => refLabel(b.ref));
    expect(order(['branch:b', 'remote-branch:origin/a'])).toEqual(['dev', 'b', 'main', 'develop', 'a', 'origin/a', 'origin/main', 'v1', 'v2']);
    expect(order([])).toEqual(['dev', 'main', 'develop', 'a', 'b', 'origin/main', 'origin/a', 'v1', 'v2']);
  });

  it('turns the tracked remote branch on the same commit into a cloud mark', () => {
    expect(badges([local, tracked, other], [])).toEqual(['main (origin/main)', 'fork/main']);
  });

  it('keeps a full remote badge when the upstream is on another commit', () => {
    expect(badges([local, other], [])).toEqual(['main', 'fork/main']);
  });

  it('shows the cloud mark only when the upstream remote is in the source filter', () => {
    expect(badges([local, tracked], [LOCAL_SOURCE, 'origin'])).toEqual(['main (origin/main)']);
    expect(badges([local, tracked], [LOCAL_SOURCE])).toEqual(['main']);
  });

  it('hides local badges, and shows the remote one in full, when local is filtered out', () => {
    expect(badges([local, tracked, tag], ['origin'])).toEqual(['origin/main', 'v1']);
  });
});
