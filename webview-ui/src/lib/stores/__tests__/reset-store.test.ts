import { describe, it, expect } from 'vitest';
import { uiStore, BOTTOM_PANEL_DEFAULT_RATIO } from '../ui.svelte';
import { branchStore } from '../branches.svelte';
import { commitStore } from '../commits.svelte';
import type { BranchInfo, Commit } from '../../types';

const branch = (name: string, current = false): BranchInfo => ({ name, current, hash: 'h', ahead: 0, behind: 0 });
const row = (hash: string): Commit => ({
  hash, abbreviatedHash: hash, subject: '', body: '', parents: [], refs: [],
  author: { name: '', email: '', date: '' }, committer: { name: '', email: '', date: '' },
});

describe('store reset', () => {
  it('puts every uiStore field back, private ones included, and stops the error timer', () => {
    uiStore.selectedCommitHash = 'b';
    uiStore.noteJump('a', 'b');
    uiStore.bottomPanelRatio = 0.3;
    uiStore.autoLoadHistory = false;
    uiStore.treeIndent = 20;
    uiStore.setError('boom');
    expect(uiStore.jumpOrigin).toBe('a');

    uiStore.reset();
    expect(uiStore.selectedCommitHash).toBeNull();
    expect(uiStore.bottomPanelRatio).toBe(BOTTOM_PANEL_DEFAULT_RATIO);
    expect(uiStore.autoLoadHistory).toBe(true);
    expect(uiStore.treeIndent).toBe(8);
    expect(uiStore.errorMessage).toBeNull();
    // The private jump is cleared: selecting its old target again marks nothing.
    uiStore.selectedCommitHash = 'b';
    expect(uiStore.jumpOrigin).toBeNull();
  });

  it('empties branchStore and commitStore, and their derived values follow', () => {
    branchStore.branches = [branch('main', true), branch('feat')];
    commitStore.setData({ commits: [row('UNCOMMITTED'), row('a')] });
    expect(branchStore.currentBranch?.name).toBe('main');
    expect(commitStore.hasUncommitted).toBe(true);

    branchStore.reset();
    commitStore.reset();
    expect(branchStore.branches).toEqual([]);
    expect(branchStore.localBranches).toEqual([]);
    expect(branchStore.currentBranch).toBeUndefined();
    expect(commitStore.commits).toEqual([]);
    expect(commitStore.hasUncommitted).toBe(false);
    expect(commitStore.commitMap.size).toBe(0);
  });
});
