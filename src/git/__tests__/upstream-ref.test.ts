import { describe, it, expect } from 'vitest';
import { splitUpstreamRef, trackedOnRemote, mainRemote, deleteRemoteBranchTarget } from '../upstream-ref';

describe('splitUpstreamRef', () => {
  it('splits remote from a simple branch', () => {
    expect(splitUpstreamRef('origin/main')).toEqual({ remote: 'origin', branch: 'main' });
  });

  it('keeps slashes in the branch portion (only the first segment is the remote)', () => {
    expect(splitUpstreamRef('origin/feature/login')).toEqual({ remote: 'origin', branch: 'feature/login' });
  });

  it('handles a custom remote name', () => {
    expect(splitUpstreamRef('upstream/release/2.0')).toEqual({ remote: 'upstream', branch: 'release/2.0' });
  });

  it('matches a remote whose name contains a slash (longest known remote wins)', () => {
    expect(splitUpstreamRef('team/fork/feat/x', ['team', 'team/fork'])).toEqual({ remote: 'team/fork', branch: 'feat/x' });
    expect(splitUpstreamRef('team/main', ['team', 'team/fork'])).toEqual({ remote: 'team', branch: 'main' });
  });

  it('returns no remote for a name without a slash', () => {
    expect(splitUpstreamRef('main')).toEqual({ remote: '', branch: 'main' });
  });
});

describe('trackedOnRemote', () => {
  it('is null without an upstream and for one in this repository', () => {
    expect(trackedOnRemote({ upstream: 'origin/x' }, ['origin'])).toEqual({ remote: 'origin', branch: 'x' });
    expect(trackedOnRemote({ upstream: 'feature/x', upstreamIsLocal: true }, ['origin', 'feature'])).toBeNull();
    expect(trackedOnRemote({}, ['origin'])).toBeNull();
    expect(trackedOnRemote(undefined, ['origin'])).toBeNull();
  });
});

describe('mainRemote', () => {
  it('is origin, else the first remote, else none', () => {
    expect(mainRemote(['fork', 'origin'])).toBe('origin');
    expect(mainRemote(['company', 'fork'])).toBe('company');
    expect(mainRemote([])).toBeNull();
  });

  it('is the one checkout.defaultRemote names, while the repository has it', () => {
    expect(mainRemote(['company', 'origin'], 'company')).toBe('company');
    expect(mainRemote(['company', 'origin'], 'gone')).toBe('origin');
  });
});

describe('deleteRemoteBranchTarget', () => {
  const local = (name: string, upstream?: string) => ({ name, upstream });
  const remote = (full: string, r: string) => ({ name: full, remote: r });

  it('takes the one on the remote of the upstream', () => {
    expect(deleteRemoteBranchTarget('feat', [local('feat', 'my/fork/feat'), remote('origin/feat', 'origin'), remote('my/fork/feat', 'my/fork')], ['origin', 'my/fork']))
      .toEqual({ remote: 'my/fork', branch: 'feat' });
  });

  it('leaves alone an upstream of another name, which other branches may track', () => {
    const branches = [local('feat', 'origin/develop'), remote('origin/develop', 'origin')];
    expect(deleteRemoteBranchTarget('feat', branches, ['origin'])).toBeNull();
    expect(deleteRemoteBranchTarget('feat', [...branches, remote('origin/feat', 'origin')], ['origin'])).toEqual({ remote: 'origin', branch: 'feat' });
  });

  it('falls back to a same-named branch on the remote that has it, origin first', () => {
    expect(deleteRemoteBranchTarget('feat', [local('feat'), remote('upstream/feat', 'upstream')], ['origin', 'upstream']))
      .toEqual({ remote: 'upstream', branch: 'feat' });
    expect(deleteRemoteBranchTarget('feat', [local('feat', 'gone/feat'), remote('upstream/feat', 'upstream'), remote('origin/feat', 'origin')], ['upstream', 'origin']))
      .toEqual({ remote: 'origin', branch: 'feat' });
  });

  it('finds nothing when no remote has the branch', () => {
    expect(deleteRemoteBranchTarget('feat', [local('feat')], ['origin'])).toBeNull();
  });
});
