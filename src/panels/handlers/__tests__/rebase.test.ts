import { describe, it, expect, vi, type Mock } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import * as vscode from 'vscode';
import { useHandlerHarness } from './handlers.helpers';

const { h, send, gitReturns } = useHandlerHarness();

describe('rebase handlers', () => {
  it('getRebaseCommits answers a failed read with failed instead of no reply, so the webview stops waiting', async () => {
    (h.gitProxy as Record<string, Mock>).getRebaseCommits.mockRejectedValueOnce(new Error('boom'));
    await send({ type: 'getRebaseCommits', payload: { base: 'abc', requestId: 'r1' } });
    expect(h.posted.find(m => m.type === 'rebaseCommitsData')?.payload).toEqual({ requestId: 'r1', commits: [], failed: true });
  });
});

describe('conflict status', () => {
  it('stageFile and refreshConflicts re-post which conflicted files are resolved', async () => {
    (h.ctxMocks as Record<string, unknown>).allConflictFiles = ['a.ts', 'b.ts'];
    gitReturns('getConflictFiles', ['b.ts'], []);
    gitReturns('getOperationState', { type: 'rebase' }, { type: 'rebase' });

    await send({ type: 'stageFile', payload: { file: 'a.ts' } });
    await send({ type: 'refreshConflicts' });
    expect(h.git.stageFile).toHaveBeenCalledWith('a.ts');
    expect(h.posted).toEqual([
      { type: 'conflictData', payload: { operation: 'rebase', files: [{ path: 'a.ts', resolved: true }, { path: 'b.ts', resolved: false }] } },
      { type: 'conflictData', payload: { operation: 'rebase', files: [{ path: 'a.ts', resolved: true }, { path: 'b.ts', resolved: true }] } },
    ]);
  });

  it('posts nothing without known conflicts, and the end of one with no operation or open file left', async () => {
    (h.ctxMocks as Record<string, unknown>).allConflictFiles = [];
    await send({ type: 'refreshConflicts' });
    expect(h.git.getConflictFiles).toBeUndefined();

    (h.ctxMocks as Record<string, unknown>).allConflictFiles = ['a.ts'];
    gitReturns('getConflictFiles', ['a.ts'], []);
    gitReturns('getOperationState', { type: null }, { type: null });
    await send({ type: 'refreshConflicts' });
    expect(h.posted).toEqual([{ type: 'conflictData', payload: { operation: 'local-changes', files: [{ path: 'a.ts', resolved: false }] } }]);
    await send({ type: 'stageFile', payload: { file: 'a.ts' } });
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('merge');
  });
});

describe('local changes before switching the working tree', () => {
  it('discard drops tracked changes even when no checkout follows (drag onto the current branch)', async () => {
    gitReturns('branches', [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }]);
    await send({ type: 'dragMerge', payload: { source: 'topic', target: 'main', mode: 'no-ff', localChanges: 'discard' } });
    expect(h.git.reset).toHaveBeenCalledWith('HEAD', 'hard');
    expect(h.git.checkout).toBeUndefined();
    expect(h.git.merge).toHaveBeenCalledWith('refs/heads/topic', { noFf: true, squash: false });
  });
});

describe('dragMerge', () => {
  it.each([
    ['default', { noFf: false, squash: false }],
    ['squash', { noFf: false, squash: true }],
  ] as const)('merges with the type asked for (%s)', async (mode, options) => {
    gitReturns('branches', [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }]);
    await send({ type: 'dragMerge', payload: { source: 'topic', target: 'main', mode } });
    expect(h.git.merge).toHaveBeenCalledWith('refs/heads/topic', options);
  });

  it('says so when a squash had nothing to bring in', async () => {
    gitReturns('branches', [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }]);
    gitReturns('merge', 'up-to-date');
    await send({ type: 'dragMerge', payload: { source: 'topic', target: 'main', mode: 'squash' } });
    expect(vscode.window.showInformationMessage).toHaveBeenCalledWith("'topic' is already merged: nothing to commit");
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('merge');
  });
});

// An operation that moves HEAD asks the refresh to scroll the graph to it.
describe('revealing HEAD after a rebase', () => {
  const REVEAL = ['full', { showHead: 'scroll' }];

  it('rebase, drag rebase and interactive rebase scroll to it', async () => {
    gitReturns('branches', [{ name: 'topic', current: true, ahead: 0, behind: 0, hash: 'h' }]);
    await send({ type: 'rebase', payload: { onto: 'main' } });
    await send({ type: 'dragRebase', payload: { source: 'topic', target: 'main' } });
    await send({ type: 'interactiveRebase', payload: { base: 'abc', todos: [] } });
    expect(h.ctxMocks.refreshAll.mock.calls).toEqual([REVEAL, REVEAL, REVEAL]);
    expect(h.git.rebase).toHaveBeenLastCalledWith('refs/heads/main');
  });

  it('drag merge only tints it', async () => {
    gitReturns('branches', [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }]);
    await send({ type: 'dragMerge', payload: { source: 'topic', target: 'main', mode: 'no-ff' } });
    expect(h.ctxMocks.refreshAll.mock.calls).toEqual([['full', { showHead: 'tint' }]]);
  });

  it('continueOperation scrolls to HEAD only when the operation it continues is a rebase', async () => {
    gitReturns('getOperationState', { type: 'rebase' }, { type: null }, { type: 'cherry-pick' }, { type: null });
    await send({ type: 'continueOperation' });
    await send({ type: 'continueOperation' });
    expect(h.ctxMocks.refreshAll.mock.calls).toEqual([
      ['full', { showHead: 'scroll' }],
      ['full', { showHead: 'tint' }],
    ]);
  });
});
