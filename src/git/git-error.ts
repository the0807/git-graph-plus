/** A git command that failed: its stderr, exit code (null when it never ran
 *  or timed out), argv and any stdout it wrote. */
export class GitError extends Error {
  constructor(
    public stderr: string,
    public exitCode: number | null,
    public args: string[],
    public stdout: string = ''
  ) {
    super(`git ${args.join(' ')} failed (exit ${exitCode}): ${stderr.trim()}`);
    this.name = 'GitError';
  }
}

/** A git command that was ended because it took too long. */
export class GitTimeoutError extends GitError {
  constructor(args: string[], public timeoutMs: number) {
    super(`Command timed out after ${timeoutMs}ms`, null, args);
    this.name = 'GitTimeoutError';
  }
}

/** Why a push without a named remote has nowhere to go: the repo has no
 *  remote, or it has several and no config picks one. */
export type NoPushRemoteReason = 'no-remote' | 'ambiguous-remote';

/** A push that needs a remote the user didn't name and git config doesn't
 *  give. The caller asks the user rather than guessing. */
export class NoPushRemoteError extends Error {
  constructor(public reason: NoPushRemoteReason) {
    super(reason === 'no-remote' ? 'No remote configured' : 'Several remotes and none configured for push');
    this.name = 'NoPushRemoteError';
  }
}

/** Why the app stopped without an error of git's: what the user chose from has
 *  changed since, git would take in more than they chose, or it can't do what
 *  was asked in this repository. `detail` is the value in question. */
const REFUSALS = {
  'rebase-list-changed': () => 'The commits to rebase changed since they were listed',
  'staged-before-squash': () => 'Staged changes would become part of the squash commit',
  'undo-changed': () => 'Something changed since the undo was shown',
  'worktree-diverged': (detail: string) => `Branch '${detail}' has commits its upstream doesn't, so it can't be fast-forwarded`,
  'worktree-gone': (detail: string) => `No other worktree has branch '${detail}' checked out`,
  'stash-gone': () => 'The stash no longer exists',
  'remote-url-invalid': () => 'Invalid remote URL: empty, starting with \'-\' or with control characters',
  'remote-url-unsupported': (detail: string) => `Unsupported remote URL: ${detail}`,
  'branch-unmerged': (detail: string) => `The branch '${detail}' is not fully merged, so nothing was deleted`,
  'flow-not-initialized': () => 'Git Flow is not initialized for this repository',
  'flow-type-missing': (detail: string) => `This repository's workflow has no ${detail} branches`,
  'flow-type-stays': (detail: string) => `A ${detail} branch is meant to stay and is not finished`,
  'flow-branch-missing': (detail: string) => `Git Flow reported success, but branch '${detail}' was not created`,
};

export type RefusalReason = keyof typeof REFUSALS;

/** An operation that the app refused, or found undone. The user sees the
 *  reason in their language (see errorMessageOf). */
export class RefusedError extends Error {
  constructor(public reason: RefusalReason, public detail = '') {
    super(REFUSALS[reason](detail));
    this.name = 'RefusedError';
  }
}
