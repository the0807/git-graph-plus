import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCommit } from '../../__tests__/commit-fixture';
import { menuAction, menuLabels } from '../../__tests__/menu-items';
import { commitContextMenu } from '../commit-context-menu';
import { branchStore } from '../stores/branches.svelte';
import { commitStore } from '../stores/commits.svelte';
import { modalStore } from '../stores/modals.svelte';
import type { LocalBranch } from '../types';
import type { BisectPick } from '../utils/bisect-pick.svelte';
import { computeBranchSets } from '../utils/branch-sets';

// feat (HEAD): C - B, on top of A, which origin/main has.
const commits = [
  makeCommit('C', { parents: ['B'], refs: [{ type: 'head', name: 'feat' }] }),
  makeCommit('B', { parents: ['A'] }),
  makeCommit('A', { parents: [], refs: [{ type: 'remote-branch', remote: 'origin', name: 'main' }] }),
];
const FEAT: LocalBranch = { name: 'feat', current: true, ahead: 0, behind: 0, hash: 'C' };
const PUSH = "Push 'feat' up to Here";

function menuOf(hash: string, branch: LocalBranch) {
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

  describe('of a branch that is not checked out', () => {
    // main (HEAD) is A. topic: D - B - A, and side: B.
    const branch = (name: string, hash: string, over: Partial<LocalBranch> = {}): LocalBranch => ({ name, hash, current: false, ahead: 0, behind: 0, ...over });
    const MAIN = branch('main', 'A', { current: true });
    function drawn(extra: { onB?: string; remoteOnB?: string }) {
      return [
        makeCommit('D', { parents: ['B'], refs: [{ type: 'branch', name: 'topic' }] }),
        makeCommit('B', { parents: ['A'], refs: [
          ...(extra.onB ? [{ type: 'branch' as const, name: extra.onB }] : []),
          ...(extra.remoteOnB ? [{ type: 'remote-branch' as const, remote: 'origin', name: extra.remoteOnB }] : []),
        ] }),
        makeCommit('A', { parents: [], refs: [{ type: 'head', name: 'main' }, { type: 'remote-branch', remote: 'origin', name: 'main' }] }),
      ];
    }
    function open(hash: string, shown: ReturnType<typeof drawn>, branches: LocalBranch[]) {
      commitStore.commits = shown;
      branchStore.branches = [MAIN, ...branches];
      return commitContextMenu(shown.find(c => c.hash === hash)!, {
        branchSets: computeBranchSets(shown, MAIN), selectedSet: new Set(), bisect: { bad: null, start: vi.fn() } as unknown as BisectPick,
        dropOutline: vi.fn(), fold: undefined, mergeFoldState: { anyExpanded: false, anyCollapsed: false },
      });
    }
    const pushes = (menu: ReturnType<typeof open>) => menuLabels(menu).filter(l => l?.includes('up to Here'));

    it('names the branch, and pushes all of it from its tip', () => {
      const topic = branch('topic', 'D');
      menuAction(open('B', drawn({}), [topic]), "Push 'topic' up to Here").action();
      expect(modalStore.push).toMatchObject({ show: true, branch: 'topic', commit: { hash: 'B' } });
      menuAction(open('D', drawn({}), [topic]), "Push 'topic' up to Here").action();
      expect(modalStore.push).toMatchObject({ show: true, branch: 'topic', commit: null });
      // What main has is on the remote.
      expect(pushes(open('A', drawn({}), [topic]))).toEqual([]);
    });

    it('lets one be picked when several have the commit', () => {
      const menu = open('B', drawn({ onB: 'side' }), [branch('topic', 'D'), branch('side', 'B')]);
      const several = menuAction(menu, 'Push up to Here');
      expect(menuLabels(several.children!)).toEqual(['topic', 'side']);
      menuAction(several.children!, 'side').action();
      expect(modalStore.push).toMatchObject({ show: true, branch: 'side', commit: null });
    });

    it('leaves out a branch whose upstream, or without one any remote, has the commit', () => {
      const shown = drawn({ remoteOnB: 'other' });
      const labels = (over: Partial<LocalBranch>) => pushes(open('B', shown, [branch('topic', 'D', over)]));
      expect(labels({})).toEqual([]);
      expect(labels({ upstream: 'origin/other', ahead: 1 })).toEqual([]);
      expect(labels({ upstream: 'origin/main', ahead: 2 })).toEqual(["Push 'topic' up to Here"]);
      expect(labels({ upstream: 'origin/other', upstreamGone: true })).toEqual([]);
    });
  });
});
