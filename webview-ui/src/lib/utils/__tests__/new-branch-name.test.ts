import { describe, it, expect, beforeEach } from 'vitest';
import { newBranchNameError, newTagNameError } from '../new-branch-name';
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

  it('refuses a name that differs from a branch only in case, as macOS and Windows do', () => {
    expect(newBranchNameError('Main')).toBe("A branch named 'main' already exists.");
  });

  it('refuses a name that is a folder of a branch, or has one as its folder', () => {
    branchStore.branches = [
      ...branchStore.branches,
      { name: 'feature/x', current: false, ahead: 0, behind: 0, hash: 'a3' },
    ];
    expect(newBranchNameError('feature')).toContain("'feature/x'");
    expect(newBranchNameError('main/next')).toContain("'main'");
    expect(newBranchNameError('feature/y')).toBeNull();
  });

  it('lets a renamed branch keep standing in its own way', () => {
    expect(newBranchNameError('Main', 'main')).toBeNull();
    expect(newBranchNameError('main/next', 'main')).toBeNull();
  });

  it('refuses a name git would reject', () => {
    expect(newBranchNameError('a..b')).toEqual(expect.any(String));
  });
});

describe('newTagNameError', () => {
  it('accepts a free name and stays quiet for an empty one', () => {
    expect(newTagNameError('v2.0')).toBeNull();
    expect(newTagNameError('  ')).toBeNull();
  });

  it('refuses an existing tag, whatever its case', () => {
    expect(newTagNameError('V1.0')).toBe("A tag named 'v1.0' already exists.");
  });

  it('refuses a tag nested with another', () => {
    expect(newTagNameError('v1.0/rc')).toContain("Tag 'v1.0' is in the way");
  });

  it('refuses the name of a local branch, which would be an ambiguous ref', () => {
    expect(newTagNameError('main')).toBe("A branch named 'main' already exists.");
  });

  it('reports an invalid ref name', () => {
    expect(newTagNameError('bad..name')).not.toBeNull();
  });
});

