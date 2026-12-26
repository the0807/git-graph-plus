import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { remoteAddress, remoteBranchTip, remoteOptions, withRemoteAddress } from '../remote-address';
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

  it('puts the short address beside each remote to pick', () => {
    expect(remoteOptions(['origin', 'team/fork']).map(o => o.hint)).toEqual(['github.com/o/r', 'host/f/r']);
  });
});
