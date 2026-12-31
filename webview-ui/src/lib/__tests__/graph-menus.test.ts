import { describe, it, expect, beforeEach, vi } from 'vitest';
import { buildMultiSelectMenu, buildUncommittedMenu, type MultiSelectMenuContext } from '../graph-menus';
import { branchStore } from '../stores/branches.svelte';
import { commitStore } from '../stores/commits.svelte';
import { modalStore } from '../stores/modals.svelte';
import { uiStore } from '../stores/ui.svelte';
import type { LocalBranch, Commit } from '../types';
import type { MenuItem } from '../../components/common/ContextMenu.svelte';
import { menuAction, menuLabels } from '../../__tests__/menu-items';

const person = { name: 'a', email: 'a@x', date: '' };
function commit(hash: string, parents: string[], over: Partial<Commit> = {}): Commit {
  return { hash, abbreviatedHash: hash.slice(0, 7), author: person, committer: person, subject: `s-${hash}`, body: '', parents, refs: [], ...over };
}
function branch(name: string, hash: string, over: Partial<LocalBranch> = {}): LocalBranch {
  return { name, current: false, ahead: 0, behind: 0, hash, ...over };
}

// Newest first, like the graph: c3 -> c2 -> c1 -> c0 (root).
const C3 = commit('c3333333', ['c2222222']);
const C2 = commit('c2222222', ['c1111111']);
const C1 = commit('c1111111', ['c0000000']);
const C0 = commit('c0000000', []);

function ctx(over: Partial<MultiSelectMenuContext> = {}): MultiSelectMenuContext {
  return {
    displayCommits: commitStore.commits,
    currentBranchCommits: new Set(),
    openSquash: vi.fn(),
    openCherryPick: vi.fn(),
    startSelectionRebase: vi.fn(),
    ...over,
  };
}

const labels = menuLabels;
const click = (items: MenuItem[], label: string) => menuAction(items, label).action();

beforeEach(() => {
  commitStore.commits = [C3, C2, C1, C0];
});

describe('buildMultiSelectMenu', () => {
  it('offers squash, rebase and cherry-pick for a contiguous chain on a branch', () => {
    branchStore.branches = [branch('feat', 'c333333')];
    uiStore.selectedCommitHashes = ['c3333333', 'c2222222'];
    expect(labels(buildMultiSelectMenu(ctx()))).toEqual([
      'Hide Changes',
      'Squash 2 commits',
      'Interactive Rebase 2 commits',
      'Cherry-pick 2 commits',
      'Cancel selection',
    ]);
  });

  it('starts the rebase on the branches holding the chain, matching tips by abbreviated hash', () => {
    branchStore.branches = [branch('feat', 'c333333')];
    uiStore.selectedCommitHashes = ['c3333333', 'c2222222'];
    const startSelectionRebase = vi.fn();
    click(buildMultiSelectMenu(ctx({ startSelectionRebase })), 'Interactive Rebase 2 commits');
    expect(startSelectionRebase).toHaveBeenCalledWith([C2, C3], ['feat']);
  });

  it('offers no rebase when no local branch holds the chain', () => {
    uiStore.selectedCommitHashes = ['c3333333', 'c2222222'];
    expect(labels(buildMultiSelectMenu(ctx()))).not.toContain('Interactive Rebase 2 commits');
  });

  it('offers no squash for a selection with a gap', () => {
    uiStore.selectedCommitHashes = ['c3333333', 'c1111111'];
    const items = labels(buildMultiSelectMenu(ctx()));
    expect(items).not.toContain('Squash 2 commits');
    expect(items).toContain('Cherry-pick 2 commits');
  });

  it('cherry-picks oldest first, without the uncommitted row', () => {
    uiStore.selectedCommitHashes = ['c3333333', 'c1111111'];
    const openCherryPick = vi.fn();
    const displayCommits = [commit('UNCOMMITTED', []), C3, C2, C1, C0];
    click(buildMultiSelectMenu(ctx({ displayCommits, openCherryPick })), 'Cherry-pick 2 commits');
    expect(openCherryPick).toHaveBeenCalledWith(['c1111111', 'c3333333']);
  });

  it('counts in the cherry-pick label only the commits it will pick', () => {
    // One selected hash is gone from the graph after a refresh.
    uiStore.selectedCommitHashes = ['c3333333', 'c1111111', 'gone0000'];
    expect(labels(buildMultiSelectMenu(ctx()))).toContain('Cherry-pick 2 commits');
  });

  it('offers no cherry-pick when a selected commit is already on HEAD', () => {
    uiStore.selectedCommitHashes = ['c3333333', 'c2222222'];
    expect(labels(buildMultiSelectMenu(ctx({ currentBranchCommits: new Set(['c2222222']) })))).not.toContain('Cherry-pick 2 commits');
  });

  it('toggles the changes panel and cancels the selection', () => {
    uiStore.selectedCommitHashes = ['c3333333', 'c2222222'];
    click(buildMultiSelectMenu(ctx()), 'Hide Changes');
    expect(uiStore.showBottomPanel).toBe(false);
    expect(labels(buildMultiSelectMenu(ctx()))[0]).toBe('View Changes');
    click(buildMultiSelectMenu(ctx()), 'Cancel selection');
    expect(uiStore.selectedCommitHashes).toEqual([]);
  });
});

describe('buildUncommittedMenu', () => {
  it('offers only Stash without a HEAD commit', () => {
    expect(labels(buildUncommittedMenu(vi.fn()))).toEqual(['Stash Changes']);
  });

  it('closes the menu before opening the stash modal', () => {
    const closeMenu = vi.fn();
    click(buildUncommittedMenu(closeMenu), 'Stash Changes');
    expect(closeMenu).toHaveBeenCalled();
    expect(modalStore.stashSave.show).toBe(true);
  });

  it('amends HEAD with its full message, marked pushed when the branch is level with its upstream', () => {
    commitStore.commits = [commit('h1111111', ['p'], { subject: 'Fix', body: 'Details', refs: [{ name: 'HEAD', type: 'head' }] })];
    branchStore.branches = [branch('main', 'h111111', { current: true, upstream: 'origin/main' })];
    const items = buildUncommittedMenu(vi.fn());
    click(items, "Amend 'main'");
    expect(modalStore.amend).toMatchObject({ show: true, hash: 'h1111111', message: 'Fix\n\nDetails', isPushed: true });
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'openScmView', payload: { returnFocus: true } });
  });

  it('treats an ahead or upstream-less branch as unpushed, and names a detached HEAD by its hash', () => {
    commitStore.commits = [commit('h1111111', ['p'], { refs: [{ name: 'HEAD', type: 'head' }] })];
    branchStore.branches = [branch('main', 'h111111', { current: true, upstream: 'origin/main', ahead: 1 })];
    click(buildUncommittedMenu(vi.fn()), "Amend 'main'");
    expect(modalStore.amend.isPushed).toBe(false);

    branchStore.branches = [];
    expect(labels(buildUncommittedMenu(vi.fn()))).toContain("Amend 'h111111'");
  });
});
