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
