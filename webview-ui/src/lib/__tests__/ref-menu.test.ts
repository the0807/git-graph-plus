import { describe, it, expect, beforeEach, vi } from 'vitest';
import { buildRefMenuItems, type RefMenuContext } from '../ref-menu';
import { applyStoreMessage } from '../store-messages';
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

  it('gives a branch checkout, merge, rebase, upstream, worktree, rename, copy and delete', () => {
    expect(labels([{ type: 'branch', name: 'feat' }])).toEqual([{
      label: 'feat',
      icon: 'git-branch',
      children: ['Checkout', "Merge into 'main'", "Rebase 'main' to Here", 'Set Upstream', 'New Worktree', 'Rename Branch', 'Pin to Left', 'Copy Branch Name', 'Delete Branch'],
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

  it('rebases the current branch onto the full ref of a branch, but not onto a tag', () => {
    const refs: Ref[] = [{ type: 'branch', name: 'feat' }, { type: 'remote-branch', remote: 'origin', name: 'feat' }, { type: 'tag', name: 'feat' }];
    const [local, remote, tag] = buildRefMenuItems(commit, refs, ctx());
    menuAction(local.children, "Rebase 'main' to Here").action();
    expect(modalStore.rebase).toEqual({ show: true, onto: 'refs/heads/feat' });
    menuAction(remote.children, "Rebase 'main' to Here").action();
    expect(modalStore.rebase.onto).toBe('refs/remotes/origin/feat');
    expect(menuLabels(tag.children)).not.toContain("Rebase 'main' to Here");
  });

  it('offers neither checkout nor delete for the checked-out branch', () => {
    expect(labels([{ type: 'head', name: 'main' }])[0].children).toEqual(['Set Upstream', 'New Worktree', 'Rename Branch', 'Pin to Left', 'Copy Branch Name']);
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

  it('opens the pull request a branch has, and creates another only once that is merged', () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    const items = () => buildRefMenuItems(commit, [{ type: 'remote-branch', remote: 'origin', name: 'feat' }], ctx())[0].children;
    const requests = () => menuLabels(items()).filter(label => label.includes('Pull Request'));
    const show = (state: 'open' | 'merged') => applyStoreMessage({ type: 'branchRequests', payload: {
      branches: [{ remote: 'origin', branch: 'feat' }],
      requests: [{ remote: 'origin', branch: 'feat', number: '#12', title: 'Feat', url: 'https://x/12', state, notes: [], hash: 'c1' }],
    } });
    show('open');
    expect(requests()).toEqual(['Open Pull Request #12']);
    globalThis.__postedMessages = [];
    menuAction(items(), 'Open Pull Request #12').action();
    expect(globalThis.__postedMessages.map(m => m.data)).toEqual([{ type: 'openExternalUrl', payload: { url: 'https://x/12' } }]);
    show('merged');
    expect(requests()).toEqual(['Open Pull Request #12', 'Create Pull Request']);
  });

  it('pushes a local branch, checked out or not, where there is a remote', () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    const [feat] = buildRefMenuItems(commit, [{ type: 'branch', name: 'feat' }], ctx());
    expect(menuLabels(feat.children)).toEqual(['Checkout', "Merge into 'main'", "Rebase 'main' to Here", 'Push', 'Create Pull Request', 'Set Upstream', 'New Worktree', 'Rename Branch', 'Pin to Left', 'Copy Branch Name', 'Delete Branch']);
    menuAction(feat.children, 'Push').action();
    expect(modalStore.push).toMatchObject({ show: true, remote: 'origin', branch: 'feat' });
    expect(labels([{ type: 'remote-branch', remote: 'origin', name: 'feat' }])[0].children).not.toContain('Push');
  });

  it('skips a detached HEAD', () => {
    expect(labels([{ type: 'head', name: 'HEAD' }], ctx({ headDetached: true }))).toEqual([]);
  });

  it('offers to open and remove the worktree of a branch checked out in one', () => {
    branchStore.worktrees = [{ path: '/wt/feat', branch: 'feat', isMain: false } as WorktreeInfo];
    expect(labels([{ type: 'branch', name: 'feat' }])).toEqual([{
      label: 'feat',
      icon: 'worktree',
      children: ['Open Worktree', 'Checkout', "Merge into 'main'", "Rebase 'main' to Here", 'Rename Branch', 'Pin to Left', 'Copy Branch Name', 'Remove Worktree', 'Delete Branch'],
    }]);
    globalThis.__postedMessages = [];
    menuAction(buildRefMenuItems(commit, [{ type: 'branch', name: 'feat' }], ctx())[0].children, 'Open Worktree').action();
    expect(globalThis.__postedMessages.map(m => m.data)).toEqual([{ type: 'openWorktreeInNewWindow', payload: { path: '/wt/feat' } }]);
  });

  it('pulls the branch of another worktree, where there is a remote', () => {
    branchStore.worktrees = [{ path: '/wt/feat', branch: 'feat', isMain: false } as WorktreeInfo];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    branchStore.branches = [{ name: 'feat', current: false, upstream: 'origin/feat', ahead: 0, behind: 0, hash: 'c1' }];
    const [feat] = buildRefMenuItems(commit, [{ type: 'branch', name: 'feat' }], ctx());
    expect(menuLabels(feat.children)).toEqual(expect.arrayContaining(['Pull', 'Push']));
    menuAction(feat.children, 'Pull').action();
    expect(modalStore.pull).toEqual({ show: true, worktreeBranch: 'feat' });
  });

  it('offers to open the main worktree, not to remove it or its branch', () => {
    branchStore.worktrees = [{ path: '/repo', branch: 'feat', isMain: true } as WorktreeInfo];
    const [{ icon, children }] = labels([{ type: 'branch', name: 'feat' }]);
    expect(icon).toBe('home');
    expect(children).toEqual(['Open Worktree', 'Checkout', "Merge into 'main'", "Rebase 'main' to Here", 'Rename Branch', 'Pin to Left', 'Copy Branch Name']);
  });

  it('leaves merge and rebase out for a commit already in the current branch', () => {
    const c = ctx({ isOnCurrentBranch: true });
    for (const ref of [{ type: 'branch', name: 'feat' }, { type: 'remote-branch', name: 'feat', remote: 'origin' }, { type: 'tag', name: 'v1' }] as Ref[]) {
      expect(labels([ref], c)[0].children).not.toContain("Merge into 'main'");
      expect(labels([ref], c)[0].children).not.toContain("Rebase 'main' to Here");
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
    menuAction(stash.children, 'Pop Stash').action();
    expect(modalStore.stashApply).toMatchObject({ show: true, index: 2, drop: true });
  });

  it('names the stash by its message in Apply and Pop, as in Drop and Create Branch', () => {
    branchStore.stashes = [{ index: 2, message: 'wip', date: '', hash: 'c1' }];
    const [stash] = buildRefMenuItems(commit, [{ type: 'stash', name: 'stash@{2}' }], ctx());
    menuAction(stash.children, 'Apply Stash').action();
    expect(modalStore.stashApply).toEqual({ show: true, hash: commit.hash, index: 2, message: 'wip', drop: false });
  });

  it('asks before dropping a stash instead of dropping it at once', () => {
    branchStore.stashes = [{ index: 2, message: 'wip', date: '', hash: 'c1' }];
    const post = vi.spyOn(getVsCodeApi(), 'postMessage');
    const [stash] = buildRefMenuItems(commit, [{ type: 'stash', name: 'stash@{2}' }], ctx());
    menuAction(stash.children, 'Drop Stash').action();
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

  it('groups what brings it in, its remote, managing it, copying and deleting', () => {
    expect(groups({ type: 'branch', name: 'feat' })).toEqual([
      ['Checkout', "Merge into 'main'", "Rebase 'main' to Here"],
      ['Set Upstream'],
      ['New Worktree', 'Rename Branch', 'Pin to Left'],
      ['Copy Branch Name'],
      ['Delete Branch'],
    ]);
  });

  it('leaves no empty group (two separators) on the checked-out branch', () => {
    expect(groups({ type: 'head', name: 'main' })).toEqual([
      ['Set Upstream'],
      ['New Worktree', 'Rename Branch', 'Pin to Left'],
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
      'Show Tag Details', 'Checkout', "Merge into 'main'", 'Copy Tag Name', 'Delete Tag',
    ]);
    menuAction(children(c), 'Checkout').action();
    expect(c.checkoutTag).toHaveBeenCalledWith('v1');

    branchStore.remotes = [{ name: 'upstream', fetchUrl: '', pushUrl: '' }];
    menuAction(children(), "Push to 'upstream'").action();
    expect(modalStore.pushTag).toMatchObject({ show: true, tagName: 'v1', remote: 'upstream' });
    const remoteDelete = menuAction(children(), 'Delete Tag from Remote');
    expect(remoteDelete.danger).toBe(true);
    remoteDelete.action();
    expect(modalStore.deleteRemoteTag).toMatchObject({ show: true, tagName: 'v1' });
  });
});
