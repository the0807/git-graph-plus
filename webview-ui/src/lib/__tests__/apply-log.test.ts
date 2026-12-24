import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCommit } from '../../__tests__/commit-fixture';
import { applyLog, revealHeadAfterOperation } from '../apply-log';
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
