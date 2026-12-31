import { describe, it, expect, vi, type Mock } from 'vitest';
import { homedir } from 'os';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import { V } from './handlers.vscode-mock';
import { useHandlerHarness } from './handlers.helpers';
import { GitError, RefusedError } from '../../../git/git-error';
import { setHostActions } from '../../../host/host-actions';
import { vscodeHostActions } from '../../../host/vscode-host-actions';

setHostActions(vscodeHostActions);

const { h, send, gitReturns } = useHandlerHarness();

describe('workspace handlers', () => {
  it('pickFolder answers with the chosen folder, or null when cancelled', async () => {
    V.showOpenDialog.mockResolvedValueOnce([{ fsPath: '/picked' }]);
    await send({ type: 'pickFolder', payload: { requestId: 'r1', defaultPath: '/repo.worktrees' } });
    expect(V.showOpenDialog).toHaveBeenCalledWith(expect.objectContaining({ canSelectFolders: true, canSelectFiles: false, defaultUri: { fsPath: '/repo.worktrees' } }));
    expect(h.posted).toContainEqual({ type: 'folderPicked', payload: { requestId: 'r1', path: '/picked' } });

    await send({ type: 'pickFolder', payload: { requestId: 'r2' } });
    expect(h.posted).toContainEqual({ type: 'folderPicked', payload: { requestId: 'r2', path: null } });
  });

  it('stashSave reports "no changes" when no stash was created', async () => {
    gitReturns('stashTop', 's0', 's0');
    await send({ type: 'stashSave', payload: { message: 'wip' } });
    expect(h.posted).toContainEqual({ type: 'error', payload: { message: 'No local changes to stash' } });
    expect(h.ctxMocks.postOperationComplete).not.toHaveBeenCalled();
  });

  it('stashSave completes when a new stash appeared', async () => {
    gitReturns('stashTop', null, 's1');
    await send({ type: 'stashSave', payload: { message: 'wip', includeUntracked: true } });
    expect(h.git.stashSave).toHaveBeenCalledWith('wip', true, undefined);
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('stashSave');
  });

  it('stashApply pops when asked to drop, applies otherwise', async () => {
    await send({ type: 'stashApply', payload: { hash: 'h1', drop: true } });
    await send({ type: 'stashApply', payload: { hash: 'h2', drop: false } });
    expect(h.git.stashPop).toHaveBeenCalledWith('h1');
    expect(h.git.stashApply).toHaveBeenCalledWith('h2');
  });

  it('stashBranch makes the branch, says so and refreshes', async () => {
    await send({ type: 'stashBranch', payload: { hash: 'h2', name: 'from-stash' } });
    expect(h.git.stashBranch).toHaveBeenCalledWith('from-stash', 'h2');
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('stashBranch');
    expect(V.showInformationMessage).toHaveBeenCalledWith("Created branch 'from-stash' from the stash");
    expect(h.ctxMocks.refreshAll).toHaveBeenCalled();
  });

  it('revealWorktree shows the folder in the file manager and refuses an option-like path', async () => {
    const reveal = vi.spyOn(vscodeHostActions, 'revealInFileManager').mockResolvedValue();
    await send({ type: 'revealWorktree', payload: { path: '/wt/feat' } });
    expect(reveal.mock.calls).toEqual([['/wt/feat']]);
    await expect(send({ type: 'revealWorktree', payload: { path: '--x' } })).rejects.toThrow();
    expect(reveal).toHaveBeenCalledTimes(1);
    reveal.mockRestore();
  });

  it('worktreeAdd expands ~ and refuses an option-like path', async () => {
    await send({ type: 'worktreeAdd', payload: { path: '~/wt/feat', branch: 'feat' } });
    expect(h.git.worktreeAdd).toHaveBeenCalledWith(homedir() + '/wt/feat', 'feat', undefined);

    await expect(send({ type: 'worktreeAdd', payload: { path: '--upload-pack=x', branch: 'feat' } })).rejects.toThrow();
    expect(h.git.worktreeAdd).toHaveBeenCalledTimes(1);
  });

  it('worktreeRemove deletes the linked branch after the worktree, with -D only when forced', async () => {
    await send({ type: 'worktreeRemove', payload: { path: '/wt/feat', deleteBranch: 'feat' } });
    expect(h.git.worktreeRemove).toHaveBeenCalledWith('/wt/feat');
    expect(h.git.deleteBranch).toHaveBeenLastCalledWith('feat', false);
    await send({ type: 'worktreeRemove', payload: { path: '/wt/feat', deleteBranch: 'feat', forceDeleteBranch: true } });
    expect(h.git.deleteBranch).toHaveBeenLastCalledWith('feat', true);
  });

  it('worktreeRemove keeps an unmerged branch and says so, but still completes', async () => {
    (h.gitProxy as Record<string, Mock>).deleteBranch.mockRejectedValueOnce(
      new GitError("error: the branch 'feat' is not fully merged.\n", 1, ['branch', '-d', 'feat']),
    );
    await send({ type: 'worktreeRemove', payload: { path: '/wt/feat', deleteBranch: 'feat' } });
    expect(h.posted.find(m => m.type === 'error')).toMatchObject({
      payload: { message: expect.stringContaining("Branch 'feat' is not fully merged, so it was kept") },
    });
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('worktreeRemove');
  });

  it('deleteBranch leaves the worktree alone when the branch would be kept, unless forced', async () => {
    const payload = { name: 'feat', worktreePath: '/wt/feat' };
    (h.gitProxy as Record<string, Mock>).assertBranchMerged.mockRejectedValueOnce(new RefusedError('branch-unmerged', 'feat'));
    await expect(send({ type: 'deleteBranch', payload })).rejects.toThrow('not fully merged');
    expect(h.git.worktreeRemove?.mock.calls ?? []).toHaveLength(0);

    await send({ type: 'deleteBranch', payload: { ...payload, force: true } });
    expect(h.git.assertBranchMerged).toHaveBeenCalledTimes(1);
    expect(h.git.worktreeRemove).toHaveBeenCalledWith('/wt/feat', true);
    expect(h.git.deleteBranch).toHaveBeenCalledWith('feat', true);
  });

  it('worktreeRemove and deleteBranch refuse an option-like worktree path', async () => {
    await expect(send({ type: 'worktreeRemove', payload: { path: '--force' } })).rejects.toThrow();
    await expect(send({ type: 'deleteBranch', payload: { name: 'feat', worktreePath: '-x' } })).rejects.toThrow();
    expect(h.git.worktreeRemove?.mock.calls ?? []).toHaveLength(0);
    expect(h.git.deleteBranch?.mock.calls ?? []).toHaveLength(0);
  });

  it('flowAction routes start/finish per flow type and rejects unknown ones', async () => {
    await send({ type: 'flowAction', payload: { flowType: 'release', action: 'start', name: '1.0' } });
    await send({ type: 'flowAction', payload: { flowType: 'hotfix', action: 'finish', name: '1.0.1' } });
    expect(h.git.flowStart).toHaveBeenCalledWith('release', '1.0');
    expect(h.git.flowFinish).toHaveBeenCalledWith('hotfix', '1.0.1');
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('flow-finish');

    // Casts: the webview's input is untrusted, whatever the protocol's types say.
    await expect(send({ type: 'flowAction', payload: { flowType: 'feature', action: 'publish' as 'start', name: 'x' } })).rejects.toThrow('Unknown flow action');
  });

  it('checkFlowStatus posts what git-flow reports', async () => {
    gitReturns('flowStatus', { cli: 'missing', initialized: false, config: null });
    await send({ type: 'checkFlowStatus' });
    expect(h.posted).toContainEqual({ type: 'flowStatus', payload: { cli: 'missing', initialized: false, config: null } });
  });

  it('getLfsFiles resets the lock backoff only when asked to recheck', async () => {
    await send({ type: 'getLfsFiles' });
    expect(h.git.resetLfsLocksBackoff).toBeUndefined();
    await send({ type: 'getLfsFiles', payload: { recheckLocks: true } });
    expect(h.git.resetLfsLocksBackoff).toHaveBeenCalled();
    expect(h.ctxMocks.postLfsData).toHaveBeenCalledTimes(2);
  });
});
