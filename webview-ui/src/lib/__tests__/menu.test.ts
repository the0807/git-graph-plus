import { describe, it, expect } from 'vitest';
import { sortRefsForMenu, joinMenuGroups, MENU_SEPARATOR } from '../menu';
import type { Ref } from '../types';

describe('sortRefsForMenu', () => {
  it('orders by kind, then name, and drops a remote HEAD', () => {
    const refs: Ref[] = [
      { type: 'tag', name: 'v1' },
      { type: 'remote-branch', name: 'main', remote: 'origin' },
      { type: 'remote-branch', name: 'HEAD', remote: 'origin' },
      { type: 'branch', name: 'zeta' },
      { type: 'head', name: 'main' },
      { type: 'branch', name: 'alpha' },
      { type: 'remote-branch', name: 'dev', remote: 'fork' },
    ];
    expect(sortRefsForMenu(refs, { defaultBranches: new Set(), worktreeBranches: new Map() }).map(r => (r.remote ? `${r.remote}/${r.name}` : r.name))).toEqual([
      'main', 'alpha', 'zeta', 'fork/dev', 'origin/main', 'v1',
    ]);
  });

  it('leaves the input untouched', () => {
    const refs: Ref[] = [{ type: 'tag', name: 'b' }, { type: 'tag', name: 'a' }];
    sortRefsForMenu(refs, { defaultBranches: new Set(), worktreeBranches: new Map() });
    expect(refs.map(r => r.name)).toEqual(['b', 'a']);
  });
});

describe('joinMenuGroups', () => {
  const item = (label: string) => ({ label, action: () => {} });

  it('separates groups and skips empty ones', () => {
    const out = joinMenuGroups([[item('a')], [], [item('b'), item('c')]]);
    expect(out.map(i => (i.separator ? '-' : i.label))).toEqual(['a', '-', 'b', 'c']);
  });

  it('adds a leading separator on request', () => {
    const out = joinMenuGroups([[item('a')]], true);
    expect(out[0]).toBe(MENU_SEPARATOR);
  });

  it('returns nothing for no items', () => {
    expect(joinMenuGroups([[], []], true)).toEqual([]);
  });
});
