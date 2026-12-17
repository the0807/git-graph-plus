import { describe, it, expect } from 'vitest';
import { headRef, remoteBranchRef, stashLabel, stashRef, tagNameOf, tagRef } from '../ref-names';

describe('ref-names', () => {
  it('builds full refs', () => {
    expect(headRef('feat/x')).toBe('refs/heads/feat/x');
    expect(remoteBranchRef('origin', 'main')).toBe('refs/remotes/origin/main');
    expect(tagRef('v1')).toBe('refs/tags/v1');
  });

  it('reads a tag name back from its full ref only', () => {
    expect(tagNameOf('refs/tags/v1')).toBe('v1');
    expect(tagNameOf('v1')).toBeNull();
    expect(tagNameOf('refs/heads/v1')).toBeNull();
  });

  it('names a stash by its message, else its selector', () => {
    expect(stashRef(2)).toBe('stash@{2}');
    expect(stashLabel({ index: 2, message: 'wip' })).toBe('wip');
    expect(stashLabel({ index: 2, message: '' })).toBe('stash@{2}');
  });
});
