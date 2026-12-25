import { describe, it, expect, vi, type Mock } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import { V } from './handlers.vscode-mock';
import { useHandlerHarness } from './handlers.helpers';
import type { WebviewMessage } from '../../../utils/message-bus';
import { GitError } from '../../../git/git-error';

const { h, send, gitReturns } = useHandlerHarness();

describe('push after an operation', () => {
  const cases: Array<{ name: string; message: WebviewMessage; done: string; force?: 'with-lease' }> = [
    { name: 'merge', message: { type: 'merge', payload: { branch: 'feat', pushAfter: true } }, done: "Merged 'feat'" },
    { name: 'rebase', message: { type: 'rebase', payload: { onto: 'main', pushAfter: true } }, done: "Rebased onto 'main'", force: 'with-lease' },
    { name: 'amendCommit', message: { type: 'amendCommit', payload: { pushAfter: true } }, done: 'Last commit amended', force: 'with-lease' },
    { name: 'cherryPick', message: { type: 'cherryPick', payload: { commit: 'abcdef123', pushAfter: true } }, done: 'Cherry-picked abcdef1' },
    { name: 'revert', message: { type: 'revert', payload: { commit: 'abcdef123', pushAfter: true } }, done: 'Reverted abcdef1' },
  ];

  it.each(cases)('$name pushes with the right force and says so', async ({ message, force }) => {
    gitReturns('pushCurrentBranch', { pushed: true });
    await send(message);
    expect(h.git.pushCurrentBranch).toHaveBeenCalledWith({ force });
    expect(h.ctxMocks.onPushed).toHaveBeenCalledWith(['HEAD']);
    expect(V.showInformationMessage).toHaveBeenCalledWith(expect.stringMatching(/ and pushed$/));
  });

  it.each(cases)('$name with no remote says the push was skipped, not that it pushed', async ({ message, done }) => {
    gitReturns('pushCurrentBranch', { pushed: false, reason: 'no-remote' });
    await send(message);
    expect(V.showInformationMessage).toHaveBeenCalledWith(`${done}. Skipped push: No remote is configured.`);
    expect(h.ctxMocks.postShowModal).not.toHaveBeenCalled();
  });

  it.each(cases)('$name with several unconfigured remotes skips the push and opens Push to pick one', async ({ message, done }) => {
    gitReturns('pushCurrentBranch', { pushed: false, reason: 'ambiguous-remote' });
    await send(message);
    expect(V.showInformationMessage).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^${done.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\. Skipped push: There are several remotes`)));
    expect(h.ctxMocks.postShowModal).toHaveBeenCalledWith({ modal: 'push' });
  });

  it.each(cases)('$name reports a failed push with the cleaned-up git error', async ({ message, done }) => {
    (h.gitProxy as Record<string, Mock>).pushCurrentBranch.mockRejectedValueOnce(
      new GitError('fatal: rejected\n', 1, ['push']),
    );
    await send(message);
    const error = h.posted.find(m => m.type === 'error');
    // Not the raw "git push failed (exit 1): fatal: rejected" text.
    expect(error).toMatchObject({ payload: { message: expect.stringMatching(/the follow-up push failed: rejected$/) } });
    expect(V.showInformationMessage).toHaveBeenCalledWith(done);
    expect(h.ctxMocks.onPushed).not.toHaveBeenCalled();
  });

  it('does not push after a cherry-pick or revert that made no commit', async () => {
    await send({ type: 'cherryPick', payload: { commit: 'abc', noCommit: true, pushAfter: true } });
    await send({ type: 'revert', payload: { commit: 'abc', noCommit: true, pushAfter: true } });
    expect(h.git.pushCurrentBranch).toBeUndefined();
  });
});
