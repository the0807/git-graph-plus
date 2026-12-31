import { NO_DOTS } from '../../../../src/git/graph-dots';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCommit } from '../../__tests__/commit-fixture';
import { applyLog, showHeadAfterOperation } from '../apply-log';
import { commitStore } from '../stores/commits.svelte';
import { graphViewStore } from '../stores/graph-view';
import { uiStore } from '../stores/ui.svelte';
import type { CommitGraphData } from '../types';

const log = (...hashes: string[]): CommitGraphData => ({
  commits: hashes.map((hash, i) => makeCommit(hash, i === 0 ? { refs: [{ type: 'head', name: 'main' }] } : {})),
  paths: [], links: [], dots: NO_DOTS, commitLeftMargin: [], hasMore: false, currentLimit: 100,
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

describe('the move to a changed graph', () => {
  const moves = (data: CommitGraphData) => { applyLog(data); return graphViewStore.morph; };

  it('is for any change, and not for a log that changes nothing', () => {
    expect(moves(log('a', 'b', 'c'))).toBe(false);
    expect(moves(log('new', 'a', 'b', 'c'))).toBe(true);
    expect(moves({ ...log('new', 'a', 'c'), viewOnly: true })).toBe(true);
    const tagged = log('new', 'a', 'c');
    tagged.commits[1].refs = [{ type: 'tag', name: 'v1' }];
    expect(moves(tagged)).toBe(true);
  });

  it('is not for the first log, more history, or one commit of its own', () => {
    expect(moves({ ...log('x'), slice: { hash: 'x' } })).toBe(false);
    commitStore.setLoadingMore(true);
    expect(moves(log('x', 'older'))).toBe(false);
    commitStore.setData({ commits: [] });
    expect(moves(log('a', 'b'))).toBe(false);
  });
});

describe('showHeadAfterOperation', () => {
  it('only scrolls to HEAD while the selection is still there, else selects it', () => {
    const jump = vi.fn();
    uiStore.selectSingle('b');
    showHeadAfterOperation('scroll', false, jump);
    expect(jump).toHaveBeenCalledTimes(1);
    expect(uiStore.selectedCommitHash).toBe('b');
    showHeadAfterOperation('scroll', true, jump);
    expect(jump).toHaveBeenCalledTimes(1);
    expect(uiStore.selectedCommitHash).toBe('a');
  });
});
