import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCommit } from '../../__tests__/commit-fixture';
import { applyLog, revealHeadAfterOperation } from '../apply-log';
import { commitStore } from '../stores/commits.svelte';
import { graphViewStore } from '../stores/graph-view';
import { rowArrivalStore, rowFlashStore } from '../stores/row-effects.svelte';
import { uiStore } from '../stores/ui.svelte';
import type { CommitGraphData } from '../types';

const log = (...hashes: string[]): CommitGraphData => ({
  commits: hashes.map((hash, i) => makeCommit(hash, i === 0 ? { refs: [{ type: 'head', name: 'main' }] } : {})),
  paths: [], links: [], dots: [], commitLeftMargin: [], hasMore: false, currentLimit: 100,
});

beforeEach(() => { applyLog(log('a', 'b', 'c')); });

describe('applyLog', () => {
  it('drops a selection the new log no longer holds, and leaves fullscreen with it', () => {
    uiStore.selectSingle('b');
    uiStore.commitDetailFullscreen = true;
    expect(applyLog(log('a', 'b'))).toBe(false);
    expect(uiStore.selectedCommitHash).toBe('b');
    expect(applyLog(log('a', 'c'))).toBe(true);
    expect(uiStore.selectedCommitHash).toBeNull();
    expect(uiStore.commitDetailFullscreen).toBe(false);
  });

  it('keeps the commits of a multi-selection that are still there', () => {
    uiStore.multiSelectArmed = true;
    uiStore.selectedCommitHashes = ['a', 'b', 'c'];
    expect(applyLog(log('a', 'c'))).toBe(false);
    expect(uiStore.selectedCommitHashes).toEqual(['a', 'c']);
    expect(applyLog(log('x'))).toBe(true);
    expect(uiStore.multiSelectArmed).toBe(false);
  });
});

describe('the fade-in of new commits', () => {
  const arriving = () => [...rowArrivalStore.hashes];

  it('marks what a refresh adds, not the first load', () => {
    expect(arriving()).toEqual([]);
    applyLog(log('new', 'a', 'b', 'c'));
    expect(arriving()).toEqual(['new']);
    // The tint is for a jump to HEAD.
    expect(rowFlashStore.hashes.size).toBe(0);
  });

  it('marks nothing when the graph shows something else than before', () => {
    const added = log('new', 'a', 'b', 'c');
    commitStore.setLoading(true); // a filter change
    applyLog(added);
    applyLog(log('a', 'b', 'c'));
    applyLog({ ...added, viewOnly: true });
    applyLog(log('a', 'b', 'c'));
    applyLog({ ...added, slice: { hash: 'new' } } as CommitGraphData);
    applyLog(log('a', 'b', 'c'));
    uiStore.slice = { hash: 'a' } as typeof uiStore.slice; // leaving one commit's history
    applyLog(added);
    expect(arriving()).toEqual([]);
  });

  it('does not take a commit a fold hid for a new one', () => {
    applyLog({ ...log('a', 'c'), hiddenHashes: ['b'] });
    applyLog(log('a', 'b', 'c'));
    expect(arriving()).toEqual([]);
  });
});

describe('the move to another view of the graph', () => {
  it('is for a fold, Simplify or a pin, the reflog toggle and a filter, not for a refresh', () => {
    applyLog(log('a', 'b', 'new'));
    expect(graphViewStore.morph).toBe(false);
    applyLog({ ...log('a', 'b'), viewOnly: true });
    expect(graphViewStore.morph).toBe(true);
    uiStore.showReflogCommits = true;
    applyLog(log('a', 'x', 'b'));
    expect([graphViewStore.morph, rowArrivalStore.hashes.size]).toEqual([true, 0]);
    applyLog(log('a', 'x', 'b'));
    expect(graphViewStore.morph).toBe(false);
    commitStore.setLoading(true);
    applyLog(log('a', 'other'));
    expect([graphViewStore.morph, rowArrivalStore.hashes.size]).toEqual([true, 0]);
  });

  it('is not for the first log', () => {
    commitStore.setData({ commits: [] });
    commitStore.setLoading(true);
    applyLog(log('a', 'b'));
    expect(graphViewStore.morph).toBe(false);
  });
});

describe('revealHeadAfterOperation', () => {
  it('only scrolls to HEAD while the selection is still there, else selects it', () => {
    const jump = vi.fn();
    uiStore.selectSingle('b');
    revealHeadAfterOperation(false, jump);
    expect(jump).toHaveBeenCalledTimes(1);
    expect(uiStore.selectedCommitHash).toBe('b');
    revealHeadAfterOperation(true, jump);
    expect(jump).toHaveBeenCalledTimes(1);
    expect(uiStore.selectedCommitHash).toBe('a');
  });
});
