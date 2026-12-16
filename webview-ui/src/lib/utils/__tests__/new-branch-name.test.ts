import { describe, it, expect, beforeEach } from 'vitest';
import { newBranchNameError } from '../new-branch-name';
import { branchStore } from '../../stores/branches.svelte';
import { i18n } from '../../i18n/index.svelte';

beforeEach(() => {
  i18n.setLocale('en');
  branchStore.branches = [
    { name: 'main', current: true, ahead: 0, behind: 0, hash: 'a1' },
    { name: 'dev', current: false, remote: 'origin', ahead: 0, behind: 0, hash: 'a2' },
  ];
  branchStore.tags = [{ name: 'v1.0', hash: 'a1' } as never];
});

describe('newBranchNameError', () => {
  it('accepts a free, valid name, and an empty one (the button stays disabled)', () => {
    expect(newBranchNameError('feature/x')).toBeNull();
    expect(newBranchNameError('dev')).toBeNull(); // only a remote branch has it
    expect(newBranchNameError('   ')).toBeNull();
  });

  it('refuses a local branch or tag name, trimmed', () => {
    expect(newBranchNameError(' main ')).toBe("A branch named 'main' already exists.");
    expect(newBranchNameError('v1.0')).toBe("A tag named 'v1.0' already exists.");
  });

  it('refuses a name git would reject', () => {
    expect(newBranchNameError('a..b')).toEqual(expect.any(String));
  });
});
