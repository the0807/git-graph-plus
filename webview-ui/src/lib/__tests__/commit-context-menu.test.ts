import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCommit } from '../../__tests__/commit-fixture';
import { menuAction, menuLabels } from '../../__tests__/menu-items';
import { commitContextMenu } from '../commit-context-menu';
import { branchStore } from '../stores/branches.svelte';
import { commitStore } from '../stores/commits.svelte';
import { modalStore } from '../stores/modals.svelte';
import type { BranchInfo } from '../types';
import type { BisectPick } from '../utils/bisect-pick.svelte';
import { computeBranchSets } from '../utils/branch-sets';

// feat (HEAD): C - B, on top of A, which origin/main has.
const commits = [
  makeCommit('C', { parents: ['B'], refs: [{ type: 'head', name: 'feat' }] }),
  makeCommit('B', { parents: ['A'] }),
  makeCommit('A', { parents: [], refs: [{ type: 'remote-branch', remote: 'origin', name: 'main' }] }),
];
const FEAT: BranchInfo = { name: 'feat', current: true, ahead: 0, behind: 0, hash: 'C' };
const PUSH = "Push 'feat' up to Here";

function menuOf(hash: string, branch: BranchInfo) {
  branchStore.branches = [branch];
  return commitContextMenu(commits.find(c => c.hash === hash)!, {
    branchSets: computeBranchSets(commits, branch), selectedSet: new Set(), bisect: { bad: null, start: vi.fn() } as unknown as BisectPick,
    dropOutline: vi.fn(), fold: undefined, mergeFoldState: { anyExpanded: false, anyCollapsed: false },
  });
}

describe('Push up to Here', () => {
  beforeEach(() => {
    commitStore.commits = commits;
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
  });

  it.each([['no upstream', {}], ['an upstream that is gone', { upstream: 'origin/feat', upstreamGone: true }]])('is offered on a branch with %s, for what no remote has', (_, over) => {
    const branch = { ...FEAT, ...over };
    menuAction(menuOf('B', branch), PUSH).action();
    expect(modalStore.push).toMatchObject({ show: true, remote: 'origin', commit: { hash: 'B' } });
    expect(menuLabels(menuOf('C', branch))).toContain(PUSH);
    expect(menuLabels(menuOf('A', branch))).not.toContain(PUSH);
  });

  it('goes by the upstream when there is one', () => {
    expect(menuLabels(menuOf('B', { ...FEAT, upstream: 'origin/main', ahead: 2 }))).toContain(PUSH);
    expect(menuLabels(menuOf('A', { ...FEAT, upstream: 'origin/main', ahead: 2 }))).not.toContain(PUSH);
  });
});
