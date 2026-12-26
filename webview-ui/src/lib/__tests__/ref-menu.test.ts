import { describe, it, expect, beforeEach, vi } from 'vitest';
import { buildRefMenuItems, type RefMenuContext } from '../ref-menu';
import { branchStore } from '../stores/branches.svelte';
import { modalStore } from '../stores/modals.svelte';
import { getVsCodeApi } from '../vscode-api';
import type { Commit, Ref, WorktreeInfo } from '../types';
import { menuAction, menuLabels } from '../../__tests__/menu-items';

const commit = { hash: 'c1' } as Commit;

function ctx(over: Partial<RefMenuContext> = {}): RefMenuContext {
  return {
    headDetached: false,
    currentBranch: 'main',
    isOnCurrentBranch: false,
    checkout: vi.fn(),
    checkoutRemote: vi.fn(),
    checkoutTag: vi.fn(),
    ...over,
  };
}

const labels = (refs: Ref[], c = ctx()) =>
  buildRefMenuItems(commit, refs, c).map(i => ({
    label: i.label,
    icon: i.icon,
    children: menuLabels(i.children),
  }));

describe('buildRefMenuItems', () => {
  beforeEach(() => {
    branchStore.worktrees = [];
    branchStore.stashes = [];
    branchStore.remotes = [];
    modalStore.closeAll();
  });

  it('gives a branch checkout, worktree, merge, upstream, rename, delete and copy', () => {
    expect(labels([{ type: 'branch', name: 'feat' }])).toEqual([{
      label: 'feat',
      icon: 'git-branch',
      children: ['Checkout', 'New Worktree', "Merge into 'main'", 'Set Upstream', 'Rename Branch', 'Pin to Left', 'Copy Branch Name', 'Delete Branch'],
    }]);
  });

  it('merges the full ref, as a branch and a tag can share a name', () => {
    const refs: Ref[] = [{ type: 'branch', name: 'feat' }, { type: 'remote-branch', remote: 'origin', name: 'feat' }, { type: 'tag', name: 'feat' }];
    const sources = buildRefMenuItems(commit, refs, ctx()).map(i => {
      menuAction(i.children, "Merge into 'main'").action();
      return modalStore.merge.source;
    });
    expect(sources).toEqual(['refs/heads/feat', 'refs/remotes/origin/feat', 'refs/tags/feat']);
  });

  it('offers neither checkout nor delete for the checked-out branch', () => {
    expect(labels([{ type: 'head', name: 'main' }])[0].children).toEqual(['New Worktree', 'Set Upstream', 'Rename Branch', 'Pin to Left', 'Copy Branch Name']);
  });

  it('creates a pull request from a remote branch, and from a local one where there is a remote', () => {
    const refs: Ref[] = [{ type: 'branch', name: 'feat' }, { type: 'remote-branch', remote: 'origin', name: 'feat' }];
    const origin = { name: 'origin', fetchUrl: '', pushUrl: '' };
    branchStore.remotes = [origin];
    globalThis.__postedMessages = [];
    for (const item of buildRefMenuItems(commit, refs, ctx())) menuAction(item.children, 'Create Pull Request').action();
    expect(globalThis.__postedMessages.map(m => m.data)).toEqual([
      { type: 'createPullRequest', payload: { branch: 'feat', remote: undefined } },
      { type: 'createPullRequest', payload: { branch: 'feat', remote: 'origin' } },
    ]);
    // GitLab's name for it.
    branchStore.remotes = [{ ...origin, mergeRequests: true }];
    for (const item of buildRefMenuItems(commit, refs, ctx())) expect(menuLabels(item.children)).toContain('Create Merge Request');
  });

  it('pushes a local branch, checked out or not, where there is a remote', () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    const [feat] = buildRefMenuItems(commit, [{ type: 'branch', name: 'feat' }], ctx());
    expect(menuLabels(feat.children)).toEqual(['Checkout', 'New Worktree', "Merge into 'main'", 'Push', 'Create Pull Request', 'Set Upstream', 'Rename Branch', 'Pin to Left', 'Copy Branch Name', 'Delete Branch']);
    menuAction(feat.children, 'Push').action();
    expect(modalStore.push).toMatchObject({ show: true, remote: 'origin', branch: 'feat' });
    expect(labels([{ type: 'remote-branch', remote: 'origin', name: 'feat' }])[0].children).not.toContain('Push');
  });

  it('skips a detached HEAD', () => {
    expect(labels([{ type: 'head', name: 'HEAD' }], ctx({ headDetached: true }))).toEqual([]);
  });

  it('offers to remove the worktree of a branch checked out in one', () => {
    branchStore.worktrees = [{ path: '/wt/feat', branch: 'feat', isMain: false } as WorktreeInfo];
    expect(labels([{ type: 'branch', name: 'feat' }])).toEqual([{
      label: 'feat',
      icon: 'worktree',
      children: ['Checkout', "Merge into 'main'", 'Rename Branch', 'Pin to Left', 'Copy Branch Name', 'Remove Worktree', 'Delete Branch'],
    }]);
  });

  it('leaves merge out for a commit already in the current branch', () => {
    const c = ctx({ isOnCurrentBranch: true });
    for (const ref of [{ type: 'branch', name: 'feat' }, { type: 'remote-branch', name: 'feat', remote: 'origin' }, { type: 'tag', name: 'v1' }] as Ref[]) {
      expect(labels([ref], c)[0].children).not.toContain("Merge into 'main'");
    }
  });

  it('routes checkout through the graph and opens modals through the store', () => {
    const c = ctx();
    const [local, remote] = buildRefMenuItems(commit, [
      { type: 'branch', name: 'feat' },
      { type: 'remote-branch', name: 'dev', remote: 'origin' },
    ], c);
    menuAction(local.children, 'Checkout').action();
    expect(c.checkout).toHaveBeenCalledWith('feat');
    menuAction(remote.children, 'Checkout').action();
    expect(c.checkoutRemote).toHaveBeenCalledWith('origin/dev', 'dev');
    menuAction(local.children, 'Delete Branch').action();
    expect(modalStore.deleteBranch).toEqual({ show: true, name: 'feat' });
  });

  it('reads the stash index from its name', () => {
    branchStore.stashes = [{ index: 2, message: 'wip', date: '', hash: 'c1' }];
    const [stash] = buildRefMenuItems(commit, [{ type: 'stash', name: 'stash@{2}' }], ctx());
    menuAction(stash.children, 'Pop (Apply & Drop)').action();
    expect(modalStore.stashApply).toMatchObject({ show: true, index: 2, drop: true });
  });

  it('names the stash by its message in Apply and Pop, as in Drop and Create Branch', () => {
    branchStore.stashes = [{ index: 2, message: 'wip', date: '', hash: 'c1' }];
    const [stash] = buildRefMenuItems(commit, [{ type: 'stash', name: 'stash@{2}' }], ctx());
    menuAction(stash.children, 'Apply').action();
    expect(modalStore.stashApply).toEqual({ show: true, hash: commit.hash, index: 2, message: 'wip', drop: false });
  });

  it('asks before dropping a stash instead of dropping it at once', () => {
    branchStore.stashes = [{ index: 2, message: 'wip', date: '', hash: 'c1' }];
    const post = vi.spyOn(getVsCodeApi(), 'postMessage');
    const [stash] = buildRefMenuItems(commit, [{ type: 'stash', name: 'stash@{2}' }], ctx());
    menuAction(stash.children, 'Drop').action();
    expect(modalStore.stashDrop).toEqual({ show: true, hash: commit.hash, index: 2, message: 'wip' });
    expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'stashDrop' }));
    post.mockRestore();
  });

  it('offers no stash menu for a name without an index', () => {
    expect(buildRefMenuItems(commit, [{ type: 'stash', name: 'stash' }], ctx())).toEqual([]);
  });

  it('opens Create Branch from Stash with the stash\'s message', () => {
    branchStore.stashes = [{ index: 2, message: 'wip', date: '', hash: 'c1' }];
    const [stash] = buildRefMenuItems(commit, [{ type: 'stash', name: 'stash@{2}' }], ctx());
    menuAction(stash.children, 'Create Branch from Stash').action();
    expect(modalStore.stashBranch).toEqual({ show: true, hash: commit.hash, index: 2, message: 'wip' });
  });
});

describe('branch submenu groups', () => {
  beforeEach(() => { branchStore.worktrees = []; });
  const groups = (ref: Ref) => {
    const out: string[][] = [[]];
    for (const ch of buildRefMenuItems(commit, [ref], ctx())[0].children ?? []) {
      if (ch.separator) out.push([]); else out[out.length - 1].push(ch.label);
    }
    return out;
  };

  it('keeps rename with the other branch actions, apart from delete', () => {
    expect(groups({ type: 'branch', name: 'feat' })).toEqual([
      ['Checkout', 'New Worktree', "Merge into 'main'", 'Set Upstream', 'Rename Branch'],
      ['Pin to Left'],
      ['Copy Branch Name'],
      ['Delete Branch'],
    ]);
  });

  it('leaves no empty group (two separators) on the checked-out branch', () => {
    expect(groups({ type: 'head', name: 'main' })).toEqual([
      ['New Worktree', 'Set Upstream', 'Rename Branch'],
      ['Pin to Left'],
      ['Copy Branch Name'],
    ]);
  });
});

describe('tag submenu', () => {
  beforeEach(() => { branchStore.remotes = []; modalStore.closeAll(); });
  const children = (c = ctx()) => buildRefMenuItems(commit, [{ type: 'tag', name: 'v1' }], c)[0].children ?? [];

  it('checks out the tag, and offers pushing it or deleting it from the remote only when there is one', () => {
    const c = ctx();
    expect(menuLabels(children(c))).toEqual([
      'Checkout', "Show 'v1' Details", "Merge into 'main'", 'Copy Tag Name', 'Delete Tag',
    ]);
    menuAction(children(c), 'Checkout').action();
    expect(c.checkoutTag).toHaveBeenCalledWith('v1');

    branchStore.remotes = [{ name: 'upstream', fetchUrl: '', pushUrl: '' }];
    menuAction(children(), "Push 'v1' to 'upstream'").action();
    expect(modalStore.pushTag).toMatchObject({ show: true, tagName: 'v1', remote: 'upstream' });
    const remoteDelete = menuAction(children(), 'Delete Tag from Remote');
    expect(remoteDelete.danger).toBe(true);
    remoteDelete.action();
    expect(modalStore.deleteRemoteTag).toMatchObject({ show: true, tagName: 'v1' });
  });
});
