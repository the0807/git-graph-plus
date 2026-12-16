import { describe, it, expect } from 'vitest';
import { REF_COLORS, detailRefs, isWorktreeRef, refBadgeColor, refLabel } from '../ref-badge';
import type { Ref } from '../types';

const ref = (type: Ref['type'], name: string, remote?: string): Ref => ({ type, name, remote });

describe('refLabel', () => {
  it('prefixes a remote branch with its remote', () => {
    expect(refLabel(ref('remote-branch', 'main', 'origin'))).toBe('origin/main');
    expect(refLabel(ref('branch', 'feat/a'))).toBe('feat/a');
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

describe('detailRefs', () => {
  it('drops stashes, the working dir and <remote>/HEAD, then orders by kind and name', () => {
    const refs = [
      ref('tag', 'v1'), ref('remote-branch', 'main', 'origin'), ref('remote-branch', 'HEAD', 'origin'),
      ref('stash', 'stash@{0}'), ref('branch', 'b'), ref('branch', 'a'), ref('head', 'c'), ref('working-dir', ''),
    ];
    expect(detailRefs(refs).map(refLabel)).toEqual(['c', 'a', 'b', 'origin/main', 'v1']);
  });
});
