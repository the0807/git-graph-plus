import { describe, it, expect } from 'vitest';
import { formatGitError, isAuthFailure, isCredentialFailure, stoppedAtConflict, transportFromRemoteUrl } from '../git-error-formatter';

describe('formatGitError', () => {
  describe('prefix stripping', () => {
    it('strips fatal: prefix', () => {
      expect(formatGitError("fatal: A branch named 'main' already exists."))
        .toBe("A branch named 'main' already exists.");
    });

    it('strips error: prefix', () => {
      expect(formatGitError("error: failed to push some refs to 'origin'"))
        .toBe("failed to push some refs to 'origin'");
    });

    it('strips warning: prefix', () => {
      expect(formatGitError('warning: LF will be replaced by CRLF in file.ts.'))
        .toBe('LF will be replaced by CRLF in file.ts.');
    });

    it('shows the error rather than a warning before it', () => {
      const stderr = [
        "warning: refname 'x' is ambiguous.",
        'error: Your local changes to the following files would be overwritten by checkout:',
        '\ta.txt',
        'Please commit your changes or stash them before you switch branches.',
        'Aborting',
      ].join('\n');
      expect(formatGitError(stderr))
        .toBe('Your local changes to the following files would be overwritten by checkout:\na.txt');
    });
  });

  describe('hint filtering', () => {
    it('drops hint lines, keeps error line', () => {
      const stderr = [
        "error: failed to push some refs to 'origin'",
        "hint: Updates were rejected because the remote contains work that you do not",
        "hint: have locally. Integrate the remote changes before pushing again.",
      ].join('\n');
      expect(formatGitError(stderr)).toBe("failed to push some refs to 'origin'");
    });

    it('drops git-flow default-branch notice when a real error follows', () => {
      const stderr = [
        'Using default branch names.',
        'fatal: Not a gitflow-enabled repo yet. Please run "git flow init" first.',
      ].join('\n');
      expect(formatGitError(stderr)).toBe('Not a gitflow-enabled repo yet. Please run "git flow init" first.');
    });
  });

  describe('file list after error', () => {
    it('appends single file on next line', () => {
      const stderr = [
        'error: Your local changes to the following files would be overwritten by checkout:',
        '\tsrc/extension.ts',
        'Please commit your changes or stash them before you switch branches.',
        'Aborting',
      ].join('\n');
      expect(formatGitError(stderr)).toBe(
        'Your local changes to the following files would be overwritten by checkout:\nsrc/extension.ts'
      );
    });

    it('joins multiple files on one line', () => {
      const stderr = [
        'error: Your local changes to the following files would be overwritten by merge:',
        '\tsrc/a.ts',
        '\tsrc/b.ts',
        '\tsrc/c.ts',
        'Please commit your changes or stash them.',
      ].join('\n');
      expect(formatGitError(stderr)).toBe(
        'Your local changes to the following files would be overwritten by merge:\nsrc/a.ts, src/b.ts, src/c.ts'
      );
    });

    it('truncates beyond 3 files with count', () => {
      const stderr = [
        'error: Your local changes to the following files would be overwritten by checkout:',
        '\tsrc/a.ts',
        '\tsrc/b.ts',
        '\tsrc/c.ts',
        '\tsrc/d.ts',
        '\tsrc/e.ts',
        'Aborting',
      ].join('\n');
      expect(formatGitError(stderr)).toBe(
        'Your local changes to the following files would be overwritten by checkout:\nsrc/a.ts, src/b.ts, src/c.ts (+2 more)'
      );
    });
  });

  describe('remote errors', () => {
    it('prefers remote error over generic error line', () => {
      const stderr = [
        'remote: error: GH013: Repository rule violations found for refs/heads/main.',
        'remote: ',
        "error: failed to push some refs to 'origin'",
      ].join('\n');
      expect(formatGitError(stderr))
        .toBe('GH013: Repository rule violations found for refs/heads/main.');
    });

    it('strips remote: fatal: prefix', () => {
      const stderr = [
        'remote: fatal: pack exceeds maximum allowed size',
        "error: failed to push some refs to 'origin'",
      ].join('\n');
      expect(formatGitError(stderr)).toBe('pack exceeds maximum allowed size');
    });

    it('joins multiple remote error lines so the actionable cause is not hidden', () => {
      const stderr = [
        'remote: error: GH006: Protected branch update failed for refs/heads/main.',
        'remote: error: At least 1 approving review is required by reviewers with write access.',
        'To github.com:o/r.git',
        ' ! [remote rejected] main -> main (protected branch hook declined)',
        "error: failed to push some refs to 'github.com:o/r.git'",
      ].join('\n');
      expect(formatGitError(stderr)).toBe(
        'GH006: Protected branch update failed for refs/heads/main. At least 1 approving review is required by reviewers with write access.'
      );
    });
  });

  // Regression: the remote's stated cause used to be discarded, leaving only the
  // generic "failed to push some refs" line (see real `git push` output).
  describe('remote rejection cause', () => {
    it('surfaces the rejection reason for a non-fast-forward push', () => {
      const stderr = [
        'To /srv/bare.git',
        ' ! [rejected]        main -> main (fetch first)',
        "error: failed to push some refs to '/srv/bare.git'",
        'hint: Updates were rejected because the remote contains work that you do not',
        'hint: have locally. Integrate the remote changes before pushing again.',
      ].join('\n');
      expect(formatGitError(stderr)).toBe('[rejected] main -> main (fetch first)');
    });

    it('is not hidden by a tag that a fetch of all remotes left alone', () => {
      const stderr = [
        'From /srv/r',
        ' ! [rejected]        nightly    -> nightly  (would clobber existing tag)',
        'error: could not fetch origin',
        "fatal: '/srv/x' does not appear to be a git repository",
        'error: could not fetch gone',
      ].join('\n');
      expect(formatGitError(stderr)).toBe("'/srv/x' does not appear to be a git repository");
    });

    it('surfaces plain remote: server messages from a pre-receive hook decline', () => {
      const stderr = [
        'remote: You are not allowed to push to the protected branch.        ',
        'remote: Please open a pull request instead.        ',
        'To /srv/bare.git',
        ' ! [remote rejected] main -> main (pre-receive hook declined)',
        "error: failed to push some refs to '/srv/bare.git'",
      ].join('\n');
      expect(formatGitError(stderr)).toBe(
        'You are not allowed to push to the protected branch. Please open a pull request instead. (pre-receive hook declined)'
      );
    });

    it('caps a chatty hook message at three lines', () => {
      const stderr = [
        'remote: line one',
        'remote: line two',
        'remote: line three',
        'remote: line four',
        'remote: line five',
        ' ! [remote rejected] main -> main (pre-receive hook declined)',
        "error: failed to push some refs to 'origin'",
      ].join('\n');
      expect(formatGitError(stderr)).toBe(
        'line one line two line three (+2 more) (pre-receive hook declined)'
      );
    });
  });

  describe('transfer progress noise', () => {
    // `git fetch --progress` writes progress to stderr, redrawing each line
    // with `\r`. A failed fetch must surface the real error, not the progress.
    const progress = [
      'remote: Enumerating objects: 287, done.        ',
      'remote: Counting objects:   0% (1/287)        \rremote: Counting objects:  50% (144/287)        \rremote: Counting objects: 100% (287/287)        \rremote: Counting objects: 100% (287/287), done.        ',
      'remote: Compressing objects:   1% (1/65)        \rremote: Compressing objects: 100% (65/65), done.        ',
      'remote: Total 287 (delta 210), reused 270 (delta 199), pack-reused 0 (from 0)        ',
      'Receiving objects:  50% (144/287)\rReceiving objects: 100% (287/287), 61.20 KiB | 1.2 MiB/s, done.',
      'Resolving deltas:  50% (105/210)\rResolving deltas: 100% (210/210), done.',
    ];

    it('surfaces the error line instead of remote progress', () => {
      const stderr = [
        ...progress,
        'From github.com:owner/repo',
        "error: cannot lock ref 'refs/remotes/origin/feature': is at 1111111 but expected 2222222",
        ' ! 2222222..3333333  feature    -> origin/feature  (unable to update local ref)',
      ].join('\n');
      expect(formatGitError(stderr)).toBe(
        "cannot lock ref 'refs/remotes/origin/feature': is at 1111111 but expected 2222222"
      );
    });

    it('still surfaces a real remote: message next to progress', () => {
      const stderr = [
        ...progress,
        'remote: Repository is archived.',
        'fatal: the remote end hung up unexpectedly',
      ].join('\n');
      expect(formatGitError(stderr)).toBe('Repository is archived.');
    });
  });

  describe('no recognised prefix', () => {
    it('returns first non-empty line as-is when no prefix matches', () => {
      expect(formatGitError('Could not apply abc1234... some commit message'))
        .toBe('Could not apply abc1234... some commit message');
    });
  });
});

describe('isAuthFailure', () => {
  it('flags credential/auth failures', () => {
    for (const stderr of [
      'fatal: Authentication failed for \'https://github.com/x/y.git/\'',
      'fatal: could not read Username for \'https://github.com\': terminal prompts disabled',
      'git@github.com: Permission denied (publickey).',
      'Host key verification failed.',
      'fatal: Could not read from remote repository.',
      'remote: Invalid username or password.',
      'remote: HTTP Basic: Access denied',
      'fatal: Authentication required',
    ]) {
      expect(isAuthFailure(stderr), stderr).toBe(true);
    }
  });

  it('does not flag unrelated errors', () => {
    for (const stderr of [
      'fatal: not a git repository',
      'error: failed to push some refs',
      'CONFLICT (content): Merge conflict in a.txt',
    ]) {
      expect(isAuthFailure(stderr), stderr).toBe(false);
    }
  });
});

describe('isCredentialFailure', () => {
  it('flags HTTP(S) credential failures a credential prompt can fix', () => {
    expect(isCredentialFailure('fatal: Authentication failed for \'https://x/y.git/\'')).toBe(true);
    expect(isCredentialFailure('remote: HTTP Basic: Access denied')).toBe(true);
  });

  it('does not flag SSH-key failures, which every auth failure check does', () => {
    for (const stderr of ['git@github.com: Permission denied (publickey).', 'Host key verification failed.']) {
      expect(isCredentialFailure(stderr)).toBe(false);
      expect(isAuthFailure(stderr)).toBe(true);
    }
  });
});

describe('transportFromRemoteUrl', () => {
  it('classifies SSH urls', () => {
    expect(transportFromRemoteUrl('git@github.com:org/repo.git')).toBe('ssh');
    expect(transportFromRemoteUrl('ssh://git@host/repo.git')).toBe('ssh');
  });

  it('classifies scp-like urls with any user, or none, as SSH', () => {
    expect(transportFromRemoteUrl('deploy@host.example:repo.git')).toBe('ssh');
    expect(transportFromRemoteUrl('host.example:org/repo.git')).toBe('ssh');
    expect(transportFromRemoteUrl('git+ssh://host/repo.git')).toBe('ssh');
  });

  it('keeps local paths, Windows drives included, as unknown', () => {
    expect(transportFromRemoteUrl('C:\\repos\\x.git')).toBe('unknown');
    expect(transportFromRemoteUrl('/srv/git/x.git')).toBe('unknown');
    expect(transportFromRemoteUrl('../x.git')).toBe('unknown');
    expect(transportFromRemoteUrl('file:///srv/x.git')).toBe('unknown');
  });

  it('classifies HTTP(S) urls', () => {
    expect(transportFromRemoteUrl('https://github.com/org/repo.git')).toBe('https');
    expect(transportFromRemoteUrl('http://host/repo.git')).toBe('https');
  });

  it('returns unknown for anything else (incl. empty)', () => {
    expect(transportFromRemoteUrl('')).toBe('unknown');
  });
});

describe('stoppedAtConflict', () => {
  it('recognises the output of a command that stopped at a new conflict', () => {
    expect(stoppedAtConflict('', 'CONFLICT (content): Merge conflict in a.ts\nAutomatic merge failed; fix conflicts and then commit the result.\n')).toBe(true);
    expect(stoppedAtConflict('error: could not apply 1a2b3c... edit\nhint: Resolve all conflicts manually, mark them as resolved with\n')).toBe(true);
    expect(stoppedAtConflict('', 'CONFLICT (modify/delete): b.ts deleted in HEAD and modified in stash.\n')).toBe(true);
  });

  it('is false for a failure that merely happens while a conflict is unresolved', () => {
    expect(stoppedAtConflict('error: you need to resolve your current index first\na.ts: needs merge\n')).toBe(false);
    expect(stoppedAtConflict('error: Committing is not possible because you have unmerged files.\n')).toBe(false);
    expect(stoppedAtConflict('fatal: bad revision \'x\'\n')).toBe(false);
  });
});
