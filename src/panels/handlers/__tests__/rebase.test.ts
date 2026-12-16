import { describe, it, expect, vi, type Mock } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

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

  it('posts nothing without known conflicts or once the operation has ended', async () => {
    (h.ctxMocks as Record<string, unknown>).allConflictFiles = [];
    await send({ type: 'refreshConflicts' });
    expect(h.git.getConflictFiles).toBeUndefined();

    (h.ctxMocks as Record<string, unknown>).allConflictFiles = ['a.ts'];
    gitReturns('getConflictFiles', []);
    gitReturns('getOperationState', { type: null });
    await send({ type: 'refreshConflicts' });
    expect(h.posted).toEqual([]);
  });
});

describe('local changes before switching the working tree', () => {
  it('discard drops tracked changes even when no checkout follows (drag onto the current branch)', async () => {
    gitReturns('branches', [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }]);
    await send({ type: 'dragMerge', payload: { source: 'topic', target: 'main', localChanges: 'discard' } });
    expect(h.git.reset).toHaveBeenCalledWith('HEAD', 'hard');
    expect(h.git.checkout).toBeUndefined();
    expect(h.git.merge).toHaveBeenCalledWith('topic', { noFf: true });
  });
});
