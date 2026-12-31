import { describe, it, expect, vi, type Mock } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import { V } from './handlers.vscode-mock';
import { useHandlerHarness } from './handlers.helpers';
import { GitError, type GitService } from '../../../git/git-service';
import { setHostActions } from '../../../host/host-actions';
import { vscodeHostActions } from '../../../host/vscode-host-actions';

const { h, send, gitReturns } = useHandlerHarness();

describe('remotes handlers', () => {
  it('fetch passes prune, then completes, writes the commit-graph and refreshes', async () => {
    gitReturns('fetch', { keptTags: [] });
    await send({ type: 'fetch', payload: { remote: 'origin', prune: true } });
    expect(h.git.fetch).toHaveBeenCalledWith('origin', { prune: true });
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('fetch');
    expect(h.ctxMocks.maybeWriteCommitGraph).toHaveBeenCalled();
    expect(h.ctxMocks.refreshAll).toHaveBeenCalled();
  });

  it('looks for the tags on the remotes with the refresh after what can change them', async () => {
    gitReturns('fetch', { keptTags: [] });
    await send({ type: 'fetch', payload: {} });
    await send({ type: 'pull', payload: {} });
    await send({ type: 'deleteRemoteTag', payload: { name: 'v1' } });
    await send({ type: 'deleteTag', payload: { name: 'v1', deleteRemote: {} } });
    const { expectChange } = h.ctxMocks.remoteTags;
    expect(expectChange).toHaveBeenCalledTimes(4);
    expect(h.ctxMocks.refreshAll).toHaveBeenCalledTimes(4);
    expectChange.mock.invocationCallOrder.forEach((order, i) => expect(order).toBeLessThan(h.ctxMocks.refreshAll.mock.invocationCallOrder[i]));
    await send({ type: 'deleteTag', payload: { name: 'v2' } });
    expect(expectChange).toHaveBeenCalledTimes(4);
  });

  it('fetch says how many tags it left as they are', async () => {
    gitReturns('fetch', { keptTags: ['nightly', 'latest'] });
    await send({ type: 'fetch', payload: {} });
    expect(V.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining('Left 2 tag(s)'));
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('fetch');
  });

  it('fetch replaces the picked tags first, and is silent about those the user kept', async () => {
    const replaceTags = [{ name: 'nightly', from: 'a', to: 'b' }];
    gitReturns('fetch', { keptTags: ['latest'] });
    await send({ type: 'fetch', payload: { remote: 'origin', tagsChecked: true, replaceTags } });
    expect(h.git.replaceTags).toHaveBeenCalledWith(replaceTags);
    expect(h.git.replaceTags.mock.invocationCallOrder[0]).toBeLessThan(h.git.fetch.mock.invocationCallOrder[0]);
    expect(V.showInformationMessage).toHaveBeenCalledWith('Fetch complete');

    h.git.replaceTags.mockRejectedValueOnce(new Error('moved'));
    await expect(send({ type: 'fetch', payload: { replaceTags } })).rejects.toThrow('moved');
    expect(h.git.fetch).toHaveBeenCalledTimes(1);
  });

  it('checkTagPush answers also when git failed, claiming nothing', async () => {
    const payload = { requestId: 'r', commit: 'abc', remotes: ['origin'] };
    const found = { missingOn: [{ remote: 'origin', commits: 1 }], branches: ['main'] };
    gitReturns('tagPushCheck', found).mockRejectedValueOnce(new Error('bad object'));
    await send({ type: 'checkTagPush', payload });
    await send({ type: 'checkTagPush', payload });
    expect(h.git.tagPushCheck).toHaveBeenCalledWith('abc', ['origin']);
    expect(h.posted).toEqual([found, { missingOn: [], branches: [] }].map(answer => ({ type: 'tagPushCheck', payload: { requestId: 'r', ...answer } })));
  });

  it('getTagClashes answers also when a remote could not be read', async () => {
    h.gitProxy.tagClashes.mockRejectedValueOnce(new Error('offline'));
    await send({ type: 'getTagClashes', payload: { requestId: 'r', remote: 'origin' } });
    expect(h.posted).toEqual([{ type: 'tagClashes', payload: { requestId: 'r', clashes: null } }]);
  });

  it('pull with stash leaves it to git --autostash, which restores the changes after any conflict', async () => {
    await send({ type: 'pull', payload: { stash: true, rebase: true } });
    expect(h.git.pull).toHaveBeenCalledWith(undefined, undefined, { rebase: true, autostash: true });
    expect(h.git.stashSave).toBeUndefined();
    expect(h.git.stashPop).toBeUndefined();
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('pull');
  });

  describe('pull in another worktree', () => {
    const inWorktree = (pull: Mock) => {
      h.gitProxy.usingNetwork.mockImplementation((run: () => Promise<unknown>) => run());
      h.ctxMocks.worktreeChanges.placeOf.mockResolvedValueOnce({ path: '/wt', gitService: { pull } as unknown as GitService });
    };

    it('only fast-forwards, whatever the config says, and leaves this worktree alone', async () => {
      const pull = vi.fn(async () => '');
      inWorktree(pull);
      await send({ type: 'pull', payload: { worktreeBranch: 'feat' } });
      expect(h.ctxMocks.worktreeChanges.placeOf).toHaveBeenCalledWith('feat');
      expect(pull).toHaveBeenCalledWith(undefined, undefined, { rebase: false, autostash: false, ffOnly: true });
      expect(h.git.pull).toBeUndefined();
      expect(V.showInformationMessage).toHaveBeenCalledWith("Pulled 'feat' in its worktree");
      expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('pull');
    });

    it('says that a branch has diverged, and offers to open its worktree', async () => {
      const openWorktree = vi.fn(async () => {});
      setHostActions({ ...vscodeHostActions, openWorktree });
      V.showWarningMessage.mockResolvedValueOnce('Open Worktree');
      inWorktree(vi.fn().mockRejectedValue(new GitError('fatal: Not possible to fast-forward, aborting.', 128, ['pull'])));
      await expect(send({ type: 'pull', payload: { worktreeBranch: 'feat' } })).rejects.toMatchObject({ reason: 'worktree-diverged', detail: 'feat' });
      await vi.waitFor(() => expect(openWorktree).toHaveBeenCalledWith('/wt'));
      expect(h.ctxMocks.postOperationComplete).not.toHaveBeenCalled();
    });

    it('passes on any other failure, and refuses a branch no worktree has any more', async () => {
      inWorktree(vi.fn().mockRejectedValue(new Error('offline')));
      await expect(send({ type: 'pull', payload: { worktreeBranch: 'feat' } })).rejects.toThrow('offline');
      await expect(send({ type: 'pull', payload: { worktreeBranch: 'gone' } })).rejects.toMatchObject({ reason: 'worktree-gone' });
      expect(V.showWarningMessage).not.toHaveBeenCalled();
      expect(h.git.pull).toBeUndefined();
    });
  });

  it('push picks push-up-to-commit, the current branch, or an explicit remote/branch', async () => {
    gitReturns('pushCommit', { pushed: true });
    gitReturns('pushCurrentBranch', { pushed: true });
    await send({ type: 'push', payload: { commit: 'abc', remote: 'origin', force: 'with-lease' } });
    expect(h.git.pushCommit).toHaveBeenCalledWith('abc', 'origin', { force: 'with-lease' });

    await send({ type: 'push', payload: {} });
    expect(h.git.pushCurrentBranch).toHaveBeenCalledWith({ force: undefined });

    await send({ type: 'push', payload: { remote: 'fork', branch: 'feat', setUpstream: true } });
    expect(h.git.push).toHaveBeenCalledWith('fork', 'feat', { force: undefined, setUpstream: true });
    // Whose pipelines are followed.
    expect(h.ctxMocks.onPushed.mock.calls).toEqual([[['abc']], [['HEAD']], [['refs/heads/feat']]]);
  });

  it('push of another branch without a remote goes to its upstream', async () => {
    gitReturns('pushBranch', { pushed: true });
    await send({ type: 'push', payload: { branch: 'feat', force: 'with-lease' } });
    expect(h.git.pushBranch).toHaveBeenCalledWith('feat', { force: 'with-lease' });
    expect(h.ctxMocks.onPushed).toHaveBeenCalledWith(['refs/heads/feat']);
  });

  it('push up to a commit sets the upstream after it when asked, and is done even if that fails', async () => {
    gitReturns('pushCommit', { pushed: true }, { pushed: true }, { pushed: true });
    const payload = { commit: 'abc', remote: 'origin', branch: 'feat' };
    await send({ type: 'push', payload });
    expect(h.git.setUpstream).toBeUndefined();
    gitReturns('setUpstream');
    await send({ type: 'push', payload: { ...payload, setUpstream: true } });
    expect(h.git.setUpstream).toHaveBeenCalledWith('feat', 'origin', 'feat');
    expect(h.posted.some(m => m.type === 'error')).toBe(false);
    h.git.setUpstream.mockRejectedValueOnce(new Error('no tracking'));
    h.ctxMocks.postOperationComplete.mockClear();
    await send({ type: 'push', payload: { ...payload, setUpstream: true } });
    expect(h.posted.find(m => m.type === 'error')).toBeTruthy();
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('push');
  });

  it('push fails instead of reporting success when no remote could be picked', async () => {
    gitReturns('pushCurrentBranch', { pushed: false, reason: 'ambiguous-remote' });
    await expect(send({ type: 'push', payload: {} })).rejects.toMatchObject({ reason: 'ambiguous-remote' });
    expect(V.showInformationMessage).not.toHaveBeenCalled();
    expect(h.ctxMocks.onPushed).not.toHaveBeenCalled();
  });

  it('push with all tags pushes the tags only after the branch went', async () => {
    const order: string[] = [];
    gitReturns('push').mockImplementationOnce(async () => { order.push('push'); });
    gitReturns('pushAllTags').mockImplementationOnce(async () => { order.push('tags'); });
    await send({ type: 'push', payload: { remote: 'origin', branch: 'main', allTagsTo: 'origin' } });
    expect(order).toEqual(['push', 'tags']);
    expect(h.git.pushAllTags).toHaveBeenCalledWith('origin');
    expect(V.showInformationMessage).toHaveBeenCalledWith('Pushed all tags');
  });

  it('push up to a commit names the branch, which may not be the one checked out', async () => {
    gitReturns('pushCommit', { pushed: true });
    await send({ type: 'push', payload: { commit: 'abc', branch: 'topic', remote: 'origin' } });
    expect(h.git.pushCommit).toHaveBeenCalledWith('abc', 'origin', expect.objectContaining({ branch: 'topic' }));
  });

  it('push with all tags pushes no tags when the branch push fails', async () => {
    (h.gitProxy as Record<string, Mock>).push.mockRejectedValueOnce(new Error('rejected'));
    await expect(send({ type: 'push', payload: { remote: 'origin', branch: 'main', allTagsTo: 'origin' } })).rejects.toThrow('rejected');
    expect(h.git.pushAllTags).toBeUndefined();
  });

  it('push still counts as done when only the tags fail, and says so', async () => {
    (h.gitProxy as Record<string, Mock>).pushAllTags.mockRejectedValueOnce(new Error('tags rejected'));
    await send({ type: 'push', payload: { remote: 'origin', branch: 'main', allTagsTo: 'origin' } });
    expect(h.posted.find(m => m.type === 'error')).toBeTruthy();
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('push');
  });

  it('push all tags goes to the chosen remote and confirms', async () => {
    await send({ type: 'pushAllTags', payload: { remote: 'fork' } });
    expect(h.git.pushAllTags).toHaveBeenCalledWith('fork');
    expect(h.ctxMocks.onPushed).toHaveBeenCalledWith([]);
    expect(h.ctxMocks.remoteTags.lookNow).toHaveBeenCalledTimes(1);
    expect(V.showInformationMessage).toHaveBeenCalledWith('Pushed all tags');
  });

  it('pushTag pushes the commits first when asked, and not the tag when they are refused', async () => {
    const payload = { name: 'v1', remote: 'fork', commitsFirst: { branch: 'topic', toUpstream: false } };
    gitReturns('pushCommit', { pushed: true });
    await send({ type: 'pushTag', payload });
    expect(h.git.pushCommit).toHaveBeenCalledWith('refs/tags/v1^{commit}', 'fork', { branch: 'topic' });
    expect(h.git.pushTag).toHaveBeenCalledTimes(1);
    // The refresh brings the look at the remotes' tags.
    expect(h.ctxMocks.refreshAll).toHaveBeenCalled();
    expect(h.ctxMocks.remoteTags.lookNow).not.toHaveBeenCalled();
    gitReturns('pushCommit').mockRejectedValueOnce(new Error('non-fast-forward'));
    await expect(send({ type: 'pushTag', payload })).rejects.toThrow('non-fast-forward');
    expect(h.git.pushTag).toHaveBeenCalledTimes(1);
  });

  it('tag push and remote tag delete go to one remote, or to all without one', async () => {
    await send({ type: 'pushTag', payload: { name: 'v1', remote: 'origin' } });
    await send({ type: 'pushTag', payload: { name: 'v2' } });
    expect(h.git.pushTag).toHaveBeenCalledWith('v1', 'origin');
    expect(h.git.pushTagToAllRemotes).toHaveBeenCalledWith('v2');
    expect(V.showInformationMessage).toHaveBeenCalledWith("Pushed tag 'v1'");
    expect(h.ctxMocks.onPushed.mock.calls).toEqual([[['refs/tags/v1']], [['refs/tags/v2']]]);
    expect(h.ctxMocks.remoteTags.lookNow).toHaveBeenCalledTimes(2);

    await send({ type: 'deleteRemoteTag', payload: { name: 'v1', remote: 'origin' } });
    await send({ type: 'deleteRemoteTag', payload: { name: 'v2' } });
    expect(h.git.deleteRemoteTag).toHaveBeenCalledWith('v1', 'origin');
    expect(h.git.deleteTagFromAllRemotes).toHaveBeenCalledWith('v2');
  });
});
