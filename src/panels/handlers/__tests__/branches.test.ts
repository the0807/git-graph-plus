import { describe, it, expect, vi, type Mock } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import { V } from './handlers.vscode-mock';
import type { GitService } from '../../../git/git-service';
import { useHandlerHarness } from './handlers.helpers';
import { GitError } from '../../../git/git-error';
import { setLogSink } from '../../../utils/log';

const { h, send, gitReturns } = useHandlerHarness();

describe('branches handlers', () => {
  it("refreshes the graph without waiting for the commit's short name", async () => {
    let answer!: (name: string) => void;
    h.ctxMocks.abbrev.mockReturnValueOnce(new Promise<string>(r => { answer = r; }));
    await send({ type: 'reset', payload: { ref: 'a'.repeat(40), mode: 'mixed' } });
    expect(h.ctxMocks.refreshAll).toHaveBeenCalled();
    expect(V.showInformationMessage).not.toHaveBeenCalled();
    answer('aaaaaaa');
    await vi.waitFor(() => expect(V.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining('aaaaaaa')));
  });

  it('createTag with push pushes the tag only once it exists', async () => {
    const order: string[] = [];
    gitReturns('createTag').mockImplementationOnce(async () => { order.push('create'); });
    gitReturns('pushTagToAllRemotes').mockImplementationOnce(async () => { order.push('push'); });
    await send({ type: 'createTag', payload: { name: 'v1', push: {} } });
    expect(order).toEqual(['create', 'push']);
    expect(h.ctxMocks.onPushed).toHaveBeenCalledWith(['refs/tags/v1']);
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('createTag');
  });

  it('createTag still completes when only its push fails, and reports the push', async () => {
    (h.gitProxy as Record<string, Mock>).pushTagToAllRemotes.mockRejectedValueOnce(new Error('denied'));
    await send({ type: 'createTag', payload: { name: 'v1', push: {} } });
    expect(h.ctxMocks.onPushed).not.toHaveBeenCalled();
    expect(h.posted.find(m => m.type === 'error')).toBeTruthy();
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('createTag');
    expect(h.ctxMocks.refreshAll).toHaveBeenCalled();
  });

  it('createTag pushes to the picked remote only, its commits first when asked', async () => {
    const order: unknown[][] = [];
    gitReturns('pushTag').mockImplementation(async (...args: unknown[]) => { order.push(['tag', ...args]); });
    gitReturns('pushCommit').mockImplementation(async (...args: unknown[]) => { order.push(['commit', ...args]); return { pushed: true }; });
    await send({ type: 'createTag', payload: { name: 'v1', ref: 'abc', push: { remote: 'fork' } } });
    await send({ type: 'createTag', payload: { name: 'v2', ref: 'abc', push: { remote: 'fork', commitsFirst: { branch: 'topic', toUpstream: false } } } });
    // The upstream may have another name than the branch: git-push finds it.
    await send({ type: 'createTag', payload: { name: 'v3', push: { remote: 'fork', commitsFirst: { branch: 'topic', toUpstream: true } } } });
    expect(order).toEqual([
      ['tag', 'v1', 'fork'],
      ['commit', 'refs/tags/v2^{commit}', 'fork', { branch: 'topic' }], ['tag', 'v2', 'fork'],
      ['commit', 'refs/tags/v3^{commit}', undefined, { branch: 'topic' }], ['tag', 'v3', 'fork'],
    ]);
    expect(h.git.pushTagToAllRemotes).toBeUndefined();
    expect(h.ctxMocks.onPushed.mock.calls).toEqual([[['refs/tags/v1']], [['refs/tags/v2']], [['refs/tags/v2']], [['refs/tags/v3']], [['refs/tags/v3']]]);
  });

  it('createTag keeps the tag local when its commits could not be pushed', async () => {
    const push = { remote: 'fork', commitsFirst: { branch: 'topic', toUpstream: false } };
    gitReturns('pushCommit').mockRejectedValueOnce(new Error('non-fast-forward')).mockResolvedValueOnce({ pushed: false, reason: 'no-remote' });
    await send({ type: 'createTag', payload: { name: 'v1', push } });
    await send({ type: 'createTag', payload: { name: 'v2', push } });
    expect(h.git.pushTag).toBeUndefined();
    expect(h.ctxMocks.onPushed).not.toHaveBeenCalled();
    expect(h.posted.filter(m => m.type === 'error')).toHaveLength(2);
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledTimes(2);
  });

  it('deleteTag with deleteRemote deletes from the remotes only after the local delete', async () => {
    const order: string[] = [];
    gitReturns('deleteTag').mockImplementationOnce(async () => { order.push('local'); });
    gitReturns('deleteTagFromAllRemotes').mockImplementationOnce(async () => { order.push('remote'); });
    await send({ type: 'deleteTag', payload: { name: 'v1', deleteRemote: {} } });
    expect(order).toEqual(['local', 'remote']);
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledTimes(1);
  });

  it('deleteTag deletes from the picked remote only, which may not have the tag', async () => {
    await send({ type: 'deleteTag', payload: { name: 'v1', deleteRemote: { remote: 'fork' } } });
    expect(h.git.deleteRemoteTag).toHaveBeenCalledWith('v1', 'fork', { missingOk: true });
    expect(h.git.deleteTagFromAllRemotes).toBeUndefined();
  });

  it('deleteTag leaves the remotes alone when the local delete fails', async () => {
    (h.gitProxy as Record<string, Mock>).deleteTag.mockRejectedValueOnce(new Error('no such tag'));
    await expect(send({ type: 'deleteTag', payload: { name: 'v1', deleteRemote: {} } })).rejects.toThrow('no such tag');
    expect((h.gitProxy as Record<string, Mock>).deleteTagFromAllRemotes).not.toHaveBeenCalled();
  });

  it('deleteTag still completes when only the remote delete fails, and reports it', async () => {
    (h.gitProxy as Record<string, Mock>).deleteTagFromAllRemotes.mockRejectedValueOnce(new Error('denied'));
    await send({ type: 'deleteTag', payload: { name: 'v1', deleteRemote: {} } });
    expect(h.posted.find(m => m.type === 'error')).toBeTruthy();
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('deleteTag');
  });

  it('getCommitRange answers the request, with an empty list when git fails', async () => {
    const range = { kind: 'between', from: 'HEAD', to: 'topic' } as const;
    gitReturns('commitRange', { commits: [], total: 4 });
    const after = { hash: 'abc', count: 50 };
    await send({ type: 'getCommitRange', payload: { range, after, requestId: 'r1' } });
    expect(h.git.commitRange).toHaveBeenCalledWith(range, { after });
    (h.gitProxy as Record<string, Mock>).commitRange.mockRejectedValueOnce(new GitError('bad', 128, ['log']));
    await send({ type: 'getCommitRange', payload: { range, requestId: 'r2' } });
    expect(h.posted.filter(m => m.type === 'commitRangeData').map(m => m.payload)).toEqual([
      { requestId: 'r1', commits: [], total: 4 },
      { requestId: 'r2', commits: [], total: 0, failed: true },
    ]);
  });

  it('logs why a best-effort read failed instead of dropping the error', async () => {
    const logged: string[] = [];
    setLogSink(line => logged.push(line));
    try {
      (h.gitProxy as Record<string, Mock>).commitRange.mockRejectedValueOnce(new GitError('bad revision', 128, ['log']));
      (h.gitProxy as Record<string, Mock>).resetImpact.mockRejectedValueOnce(new Error('boom'));
      await send({ type: 'getCommitRange', payload: { range: { kind: 'between', from: 'a', to: 'b' }, requestId: 'r' } });
      await send({ type: 'getResetImpact', payload: { ref: 'abc', requestId: 'r' } });
    } finally {
      setLogSink(null);
    }
    expect(logged).toEqual([
      expect.stringContaining('reading the commit range failed'),
      expect.stringContaining('reading the reset impact failed: boom'),
    ]);
  });

  it.each([
    ['squash', 'squashMergeMessage'],
    ['no-ff', 'noFfMergeMessage'],
  ] as const)('getMergeMessage answers with git\'s message for %s, or empty when git fails', async (mode, method) => {
    gitReturns(method, 'the message');
    await send({ type: 'getMergeMessage', payload: { source: 'topic', mode, requestId: 'r1' } });
    (h.gitProxy as Record<string, Mock>)[method].mockRejectedValueOnce(new GitError('bad', 128, ['log']));
    await send({ type: 'getMergeMessage', payload: { source: 'gone', mode, requestId: 'r2' } });
    expect(h.posted.filter(m => m.type === 'mergeMessageData').map(m => m.payload)).toEqual([
      { requestId: 'r1', message: 'the message' },
      { requestId: 'r2', message: '' },
    ]);
  });

  it('publishes a new branch on the remote picked', async () => {
    gitReturns('publishBranch', { pushed: true });
    await send({ type: 'createBranch', payload: { name: 'feat', publish: true, publishRemote: 'fork' } });
    expect(h.git.publishBranch).toHaveBeenCalledWith('feat', 'fork');
    expect(h.ctxMocks.onPushed).toHaveBeenCalledWith(['refs/heads/feat']);
  });

  it('publishing a new branch with several unconfigured remotes reports why it was skipped', async () => {
    gitReturns('publishBranch', { pushed: false, reason: 'ambiguous-remote' });
    await send({ type: 'createBranch', payload: { name: 'feat', publish: true } });
    expect(h.posted.find(m => m.type === 'error')).toMatchObject({
      payload: { message: expect.stringContaining('several remotes') },
    });
  });

  it('deletes the remote branch on the remote of the upstream, read before the local branch goes', async () => {
    const order: string[] = [];
    (h.gitProxy as Record<string, Mock>).branches.mockImplementationOnce(async () => {
      order.push('branches');
      return [{ name: 'feat', remote: undefined, upstream: 'fork/feat' }, { name: 'origin/feat', remote: 'origin' }, { name: 'fork/feat', remote: 'fork' }];
    });
    gitReturns('remotes', [{ name: 'origin' }, { name: 'fork' }]);
    (h.gitProxy as Record<string, Mock>).deleteBranch.mockImplementationOnce(async () => { order.push('deleteBranch'); });
    await send({ type: 'deleteBranch', payload: { name: 'feat', deleteRemote: true } });
    expect(order).toEqual(['branches', 'deleteBranch']);
    expect(h.git.deleteRemoteBranch).toHaveBeenCalledWith('feat', 'fork');
  });

  it('without an upstream deletes the same-named branch on the remote that has it, and reports a failure', async () => {
    gitReturns('branches', [{ name: 'feat' }, { name: 'upstream/feat', remote: 'upstream' }]);
    gitReturns('remotes', [{ name: 'origin' }, { name: 'upstream' }]);
    (h.gitProxy as Record<string, Mock>).deleteRemoteBranch.mockRejectedValueOnce(new Error('denied'));
    await send({ type: 'deleteBranch', payload: { name: 'feat', deleteRemote: true } });
    expect(h.git.deleteRemoteBranch).toHaveBeenCalledWith('feat', 'upstream');
    expect(h.posted).toContainEqual(expect.objectContaining({ type: 'error' }));
  });
});

describe('merge', () => {
  it('a squash that brings nothing in says so, still deletes the source, and skips the push', async () => {
    gitReturns('merge', 'up-to-date');
    await send({ type: 'merge', payload: { branch: 'feat', squash: true, deleteSource: true, pushAfter: true } });
    expect(h.git.deleteBranch).toHaveBeenCalledWith('feat', true);
    expect(h.git.pushCurrentBranch).toBeUndefined();
    expect(V.showInformationMessage).toHaveBeenCalledWith("'feat' is already merged: nothing to commit");
  });
});

describe('local changes before switching the working tree', () => {
  it('checkout keeps changes with --merge, stashes them with untracked files, or discards tracked changes only', async () => {
    await send({ type: 'checkout', payload: { ref: 'a', localChanges: 'keep' } });
    expect(h.git.checkout).toHaveBeenLastCalledWith('a', { merge: true });

    await send({ type: 'checkout', payload: { ref: 'b', localChanges: 'stash' } });
    expect(h.git.stashSave).toHaveBeenCalledWith('Auto-stash before checkout', true, undefined);
    expect(h.git.checkout).toHaveBeenLastCalledWith('b', {});

    await send({ type: 'checkout', payload: { ref: 'c', localChanges: 'discard' } });
    // Like `git checkout -f`: tracked changes go, untracked files are not cleaned.
    expect(h.git.reset).toHaveBeenCalledWith('HEAD', 'hard');
    expect(h.git.checkout).toHaveBeenLastCalledWith('c', { force: true });
    expect(h.git.clean).toBeUndefined();

    await send({ type: 'checkout', payload: { ref: 'd' } });
    expect(h.git.checkout).toHaveBeenLastCalledWith('d', {});
    expect(h.git.stashSave).toHaveBeenCalledTimes(1);
  });

  it('createBranch with checkout carries changes over for keep and drops them for discard', async () => {
    await send({ type: 'createBranch', payload: { name: 'x', checkout: true, localChanges: 'keep' } });
    expect(h.git.createAndCheckoutBranch).toHaveBeenLastCalledWith('x', undefined, { merge: true });
    await send({ type: 'createBranch', payload: { name: 'y', checkout: true, localChanges: 'stash' } });
    expect(h.git.createAndCheckoutBranch).toHaveBeenLastCalledWith('y', undefined, {});
    expect(h.git.stashSave).toHaveBeenCalled();
    await send({ type: 'createBranch', payload: { name: 'z', checkout: true, localChanges: 'discard' } });
    expect(h.git.reset).toHaveBeenCalledWith('HEAD', 'hard');
    expect(h.git.createAndCheckoutBranch).toHaveBeenLastCalledWith('z', undefined, { force: true });
  });

  it('fast-forward with discard forces the checkout after dropping tracked changes', async () => {
    await send({ type: 'fastForward', payload: { local: 'main', remote: 'origin/main', localChanges: 'discard' } });
    expect(h.git.reset).toHaveBeenCalledWith('HEAD', 'hard');
    expect(h.git.checkout).toHaveBeenCalledWith('main', { force: true });
  });

  it('goes back to the branch the stashed changes were made on before popping them when the fast-forward fails', async () => {
    gitReturns('stashTop', 's0', 's1'); // the stash made a new entry
    gitReturns('branches', [{ name: 'topic', current: true, ahead: 0, behind: 0, hash: 'h' }]);
    (h.gitProxy as Record<string, Mock>).merge.mockRejectedValueOnce(new Error('Not possible to fast-forward'));
    const order: string[] = [];
    (h.gitProxy as Record<string, Mock>).checkout.mockImplementation(async (ref: string) => { order.push(`checkout ${ref}`); });
    (h.gitProxy as Record<string, Mock>).stashPop.mockImplementation(async () => { order.push('pop'); });

    await expect(send({ type: 'fastForward', payload: { local: 'main', remote: 'origin/main', localChanges: 'stash' } })).rejects.toThrow();

    expect(order).toEqual(['checkout main', 'checkout topic', 'pop']);
  });

  it('fast-forwards to the full remote-tracking ref, never a same-named local branch', async () => {
    await send({ type: 'fastForward', payload: { local: 'main', remote: 'origin/main', localChanges: 'discard' } });
    expect(h.git.merge).toHaveBeenCalledWith('refs/remotes/origin/main', { ffOnly: true });
    await send({ type: 'fastForward', payload: { local: 'topic', remote: 'origin/topic', noCheckout: true } });
    expect(h.git.fastForwardRef).toHaveBeenCalledWith('topic', 'refs/remotes/origin/topic');
  });

  it('fast-forwards a branch of another worktree there, leaving this one alone', async () => {
    const merge = vi.fn(async () => 'merged');
    h.ctxMocks.worktreeChanges.placeOf.mockResolvedValueOnce({ path: '/wt', gitService: { merge } as unknown as GitService });
    await send({ type: 'fastForward', payload: { local: 'topic', remote: 'origin/topic', noCheckout: true } });
    expect(merge).toHaveBeenCalledWith('refs/remotes/origin/topic', { ffOnly: true });
    expect([h.git.fastForwardRef, h.git.merge, h.git.checkout]).toEqual([undefined, undefined, undefined]);
  });
});

describe('a new commit at HEAD', () => {
  const TINT = ['full', { showHead: 'tint' }];

  it('is tinted without scrolling to it', async () => {
    await send({ type: 'merge', payload: { branch: 'topic' } });
    await send({ type: 'cherryPick', payload: { commit: 'abc1234' } });
    await send({ type: 'revert', payload: { commit: 'abc1234' } });
    await send({ type: 'commitFixup', payload: { commit: 'abc1234' } });
    await send({ type: 'commitSquash', payload: { commit: 'abc1234' } });
    expect(h.ctxMocks.refreshAll.mock.calls).toEqual([TINT, TINT, TINT, TINT, TINT]);
  });

  it('is not claimed when none was made', async () => {
    await send({ type: 'cherryPick', payload: { commit: 'abc1234', noCommit: true } });
    await send({ type: 'revert', payload: { commit: 'abc1234', noCommit: true } });
    gitReturns('merge', 'up-to-date');
    await send({ type: 'merge', payload: { branch: 'topic' } });
    expect(h.ctxMocks.refreshAll.mock.calls).toEqual([['full', {}], ['full', {}], []]);
  });
});

describe('reset', () => {
  it('refreshes with showHead, so the graph scrolls to where HEAD moved', async () => {
    await send({ type: 'reset', payload: { ref: 'abc1234', mode: 'hard' } });
    expect(h.git.reset).toHaveBeenCalledWith('abc1234', 'hard');
    expect(h.ctxMocks.refreshAll).toHaveBeenCalledWith('full', { showHead: 'scroll' });
  });
});

describe('undo', () => {
  it('answers without a plan when it could not be read', async () => {
    h.gitProxy.undoPlan.mockRejectedValueOnce(new Error('boom'));
    await send({ type: 'getUndoPlan', payload: { requestId: 'r' } });
    expect(h.posted).toEqual([{ type: 'undoPlanData', payload: { requestId: 'r', plan: null } }]);
  });

  it('runs the plan shown, then scrolls to where HEAD went', async () => {
    const plan = { kind: 'checkout', message: 'm', from: 'a', to: 'main', detached: false } as const;
    await send({ type: 'undo', payload: { plan } });
    expect(h.git.undo).toHaveBeenCalledWith(plan);
    expect(h.ctxMocks.refreshAll).toHaveBeenCalledWith('full', { showHead: 'scroll' });
  });
});

describe('cleaning up branches', () => {
  it('deleteBranches tells which branches are still there', async () => {
    gitReturns('deleteBranches', { deleted: ['a'], kept: ['b', 'c'] });
    await send({ type: 'deleteBranches', payload: { branches: [{ name: 'a', hash: '1' }] } });
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('deleteBranches');
    expect(h.posted.filter(m => m.type === 'error')).toEqual([{ type: 'error', payload: { message: expect.stringContaining('b, c') as string } }]);
  });

  it('getBranchCleanup answers also when the branches could not be read', async () => {
    h.gitProxy.branchCleanup.mockRejectedValueOnce(new Error('boom'));
    await send({ type: 'getBranchCleanup', payload: { requestId: 'r' } });
    expect(h.posted).toEqual([{ type: 'branchCleanupData', payload: { requestId: 'r', cleanup: null } }]);
  });
});
