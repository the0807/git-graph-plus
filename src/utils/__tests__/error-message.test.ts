import { describe, it, expect, vi } from 'vitest';

// t() hands back the id and its arguments, so a test sees which message it picked.
vi.mock('../l10n', () => ({ t: (id: string, ...args: string[]) => [id, ...args].join('|') }));

import { errorMessageOf, noPushRemoteText } from '../error-message';
import { GitError, GitTimeoutError, NoPushRemoteError, RefusedError } from '../../git/git-service';

describe('errorMessageOf', () => {
  it("shows a GitError's cleaned-up stderr, not the whole command line", () => {
    const err = new GitError('error: pathspec \'nope\' did not match any file(s) known to git\n', 1, ['checkout', 'nope']);
    expect(errorMessageOf(err)).not.toContain('git checkout failed');
    expect(errorMessageOf(err)).toContain("pathspec 'nope'");
  });

  it('names the command and its exit code when git printed nothing, as a silent hook does', () => {
    expect(errorMessageOf(new GitError('', 1, ['merge', 'topic']))).toBe('gitFailedSilently|merge|1');
    expect(errorMessageOf(new GitError('  \n', null, ['push']))).toBe('gitFailedSilently|push|?');
  });

  it.each([
    ['rebase-list-changed', 'rebaseListChanged'], ['staged-before-squash', 'stagedBeforeSquash'], ['stash-gone', 'stashGone'],
  ] as const)('explains why an operation was refused: %s', (reason, id) => {
    expect(errorMessageOf(new RefusedError(reason))).toBe(id);
  });

  it.each([
    ['remote-url-invalid', '', 'remoteUrlInvalid'], ['remote-url-unsupported', 'ext::', 'remoteUrlUnsupported|ext::'],
    ['flow-not-initialized', '', 'flowNotInitialized'], ['flow-type-missing', 'bugfix', 'flowTypeMissing|bugfix'],
    ['flow-type-stays', 'support', 'flowTypeStays|support'], ['worktree-diverged', 'feat', 'worktreeDiverged|feat'], ['worktree-gone', 'feat', 'worktreeGone|feat'], ['flow-branch-missing', 'feature/x', 'flowBranchMissing|feature/x'],
  ] as const)('says what was refused: %s', (reason, detail, text) => {
    expect(errorMessageOf(new RefusedError(reason, detail))).toBe(text);
  });

  it('says which command took too long, in seconds', () => {
    expect(errorMessageOf(new GitTimeoutError(['log', '--all'], 60_000))).toBe('gitTimedOut|log|60');
    expect(errorMessageOf(new GitTimeoutError(['-c', 'a.b=c', '-c', 'd.e=f', 'fetch'], 60_000))).toBe('gitTimedOut|fetch|60');
  });

  it('explains a skipped push and shows any other error as is', () => {
    expect(errorMessageOf(new NoPushRemoteError('no-remote'))).toBe(noPushRemoteText('no-remote'));
    expect(errorMessageOf(new Error('boom'))).toBe('boom');
    expect(errorMessageOf('plain')).toBe('plain');
  });
});
