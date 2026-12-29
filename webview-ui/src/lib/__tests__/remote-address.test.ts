import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { badgeLabel, cloudLabel, cloudTip, remoteAddress, remoteBranchLabel, remoteBranchOptions, remoteBranchTip, remoteOptions, withRemoteAddress } from '../remote-address';
import { branchStore } from '../stores/branches.svelte';

const SAME = 'https://github.com/o/r.git';

beforeEach(() => {
  branchStore.remotes = [
    { name: 'origin', fetchUrl: SAME, pushUrl: SAME },
    { name: 'team/fork', fetchUrl: 'https://me:secret@host/f/r.git', pushUrl: 'git@host:f/r.git' },
  ];
});
afterEach(() => { branchStore.remotes = []; });

describe('remote addresses', () => {
  it('names both addresses of a remote that pushes elsewhere, without its login', () => {
    expect(remoteAddress('origin')).toBe(SAME);
    expect(remoteAddress('team/fork')).toBe('Fetch: https://***@host/f/r.git\nPush: git@host:f/r.git');
  });

  it('adds the address below a text, and nothing for an unknown remote', () => {
    expect(withRemoteAddress('new (origin/x)', 'origin')).toBe(`new (origin/x)\n${SAME}`);
    expect(withRemoteAddress('gone', 'gone')).toBe('gone');
  });

  it('finds the remote of a branch by the configured names', () => {
    expect(remoteBranchTip('team/fork/a/b')).toContain('team/fork/a/b\nFetch: ');
    expect(remoteBranchTip('main')).toBe('main');
  });

  it('names on a cloud the upstream, or every remote of a tag', () => {
    expect(cloudLabel({ upstream: 'origin/main' })).toBe('origin/main');
    expect(cloudTip({ upstream: 'origin/main' })).toBe(`origin/main\n${SAME}`);
    expect(cloudLabel({ tagOn: ['origin', 'team/fork'] })).toBe('origin, team/fork');
    expect(cloudTip({ tagOn: ['origin', 'gone'] })).toBe(`origin\n${SAME}\ngone`);
  });

  it('leaves the remote out of a branch beside a cloud only while it is the only one', () => {
    expect(remoteBranchLabel('origin/a/b')).toBe('origin/a/b');
    branchStore.remotes = [branchStore.remotes[1]];
    expect(remoteBranchLabel('team/fork/a/b')).toBe('a/b');
    expect(remoteBranchOptions(['team/fork/a'])).toMatchObject([{ value: 'team/fork/a', label: 'a' }]);
    // Of a remote that is gone.
    expect(remoteBranchLabel('origin/a')).toBe('origin/a');
    branchStore.remotes = [];
    expect(remoteBranchLabel('origin/a')).toBe('origin/a');
  });

  it('shortens no badge but that of a remote branch', () => {
    branchStore.remotes = [branchStore.remotes[0]];
    expect(badgeLabel({ type: 'remote-branch', name: 'x', remote: 'origin' })).toBe('x');
    expect(badgeLabel({ type: 'branch', name: 'origin/x' })).toBe('origin/x');
  });

  it('puts the short address beside each remote to pick', () => {
    expect(remoteOptions(['origin', 'team/fork']).map(o => o.hint)).toEqual(['github.com/o/r', 'host/f/r']);
  });
});
