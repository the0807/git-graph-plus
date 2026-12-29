import { LOCAL_SOURCE } from '../../../../src/git/source-filter';
import { describe, it, expect } from 'vitest';
import { REF_COLORS, detailRefBadges, graphRefBadges, refBadgeColor, refBadgeIcons, refKey, refLabel, worktreeIconOf, type BadgeSource } from '../ref-badge';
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

const worktree = (isMain: boolean) => ({ path: '/w', hash: 'h', branch: '', detached: false, locked: false, prunable: false, isMain });
const NO_ORDER: BadgeSource = { defaultBranches: new Set(), worktreeBranches: new Map(), tagRemotes: new Map() };

describe('refBadgeIcons', () => {
  it('names the kind of every ref, with the check mark first on the current branch', () => {
    const kinds = [ref('branch', 'a'), ref('head', 'a'), ref('remote-branch', 'a', 'origin'), ref('tag', 'v1'), ref('stash', 'stash@{0}')];
    expect(kinds.map(r => refBadgeIcons(r, null))).toEqual([['git-branch'], ['check'], ['cloud'], ['tag'], ['archive']]);
    expect(refBadgeIcons(kinds[0], 'home')).toEqual(['home']);
    expect(refBadgeIcons({ type: 'branch', name: 'b' }, null, true)).toEqual(['loading']);
  });
});

describe('worktreeIconOf', () => {
  const wt = new Map([['feat', worktree(false)], ['main', worktree(true)]]);

  it('marks a local branch checked out in another worktree, the main one by a house', () => {
    expect(worktreeIconOf(ref('branch', 'feat'), wt)).toBe('worktree');
    expect(worktreeIconOf(ref('branch', 'main'), wt)).toBe('home');
  });

  it('marks no other branch or ref, nor the branch checked out here', () => {
    for (const r of [ref('branch', 'dev'), ref('head', 'feat'), ref('tag', 'feat'), ref('remote-branch', 'feat', 'origin')]) expect(worktreeIconOf(r, wt), r.type).toBeNull();
  });
});

describe('refBadgeColor', () => {
  it('colors tags, stashes and worktree branches the same everywhere', () => {
    expect(refBadgeColor(ref('tag', 'v1'), null, '#123')).toBe(REF_COLORS.tag);
    expect(refBadgeColor(ref('stash', 'stash@{0}'), null, '#123')).toBe(REF_COLORS.stash);
    expect(refBadgeColor(ref('branch', 'feat'), 'worktree', '#123')).toBe(REF_COLORS.worktree);
  });
  it('gives a branch its lane color, or the plain branch color without one', () => {
    expect(refBadgeColor(ref('branch', 'main'), null, '#123')).toBe('#123');
    expect(refBadgeColor(ref('branch', 'main'), null)).toBe(REF_COLORS.branch);
  });
});

describe('detailRefBadges', () => {
  it('drops stashes and <remote>/HEAD, then orders by kind and name', () => {
    const refs = [
      ref('tag', 'v1'), ref('remote-branch', 'main', 'origin'), ref('remote-branch', 'HEAD', 'origin'),
      ref('stash', 'stash@{0}'), ref('branch', 'b'), ref('branch', 'a'), ref('head', 'c'),
    ];
    expect(detailRefBadges(refs, () => undefined, NO_ORDER).map(b => refLabel(b.ref))).toEqual(['c', 'a', 'b', 'origin/main', 'v1']);
  });

  it('shows an upstream on the same commit as a cloud on its branch', () => {
    const refs = [ref('head', 'main'), ref('remote-branch', 'main', 'origin'), ref('remote-branch', 'x', 'origin')];
    expect(detailRefBadges(refs, () => 'origin/main', NO_ORDER).map(b => [refLabel(b.ref), b.cloud]))
      .toEqual([['main', { upstream: 'origin/main' }], ['origin/x', null]]);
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
  const badges = (refs: Ref[], filter: string[], tagRemotes: BadgeSource['tagRemotes'] = new Map()) =>
    graphRefBadges(refs, filter, upstreamOf, { ...NO_ORDER, tagRemotes }).map(b => `${refLabel(b.ref)}${b.cloud ? ` (${'upstream' in b.cloud ? b.cloud.upstream : b.cloud.tagOn.join()})` : ''}`);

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
    const order = (defaults: string[]) => graphRefBadges(refs, [], () => undefined, { ...NO_ORDER, defaultBranches: new Set(defaults) }).map(b => refLabel(b.ref));
    expect(order(['branch:b', 'remote-branch:origin/a'])).toEqual(['dev', 'b', 'main', 'develop', 'a', 'origin/a', 'origin/main', 'v1', 'v2']);
    expect(order([])).toEqual(['dev', 'main', 'develop', 'a', 'b', 'origin/main', 'origin/a', 'v1', 'v2']);
  });

  it('puts the branches of other worktrees last among the branches, the main one\'s before the rest', () => {
    const refs: Ref[] = [tag, tracked, { type: 'branch', name: 'a' }, { type: 'branch', name: 'z' }, local, { type: 'branch', name: 'c' }, head];
    const order = { ...NO_ORDER, defaultBranches: new Set(['branch:main']), worktreeBranches: new Map([['a', worktree(false)], ['main', worktree(true)]]) };
    expect(graphRefBadges(refs, [], () => undefined, order).map(b => refLabel(b.ref))).toEqual(['dev', 'c', 'z', 'main', 'a', 'origin/main', 'v1']);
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

  it('marks a tag with the shown remotes it is on', () => {
    const on = new Map([['v1', ['origin', 'fork']]]);
    expect(badges([tag, { type: 'tag', name: 'mine' }], [], on)).toEqual(['mine', 'v1 (origin,fork)']);
    expect(badges([tag], ['fork'], on)).toEqual(['v1 (fork)']);
    expect(badges([tag], [LOCAL_SOURCE], on)).toEqual(['v1']);
  });

  it('hides local badges, and shows the remote one in full, when local is filtered out', () => {
    expect(badges([local, tracked, tag], ['origin'])).toEqual(['origin/main', 'v1']);
  });
});
