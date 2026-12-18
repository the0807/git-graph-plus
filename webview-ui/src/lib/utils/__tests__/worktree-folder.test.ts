import { describe, it, expect } from 'vitest';
import { worktreeFolder, parentFolder } from '../worktree-folder';

describe('worktreeFolder', () => {
  it('puts the branch under the base path, slashes turned into dashes', () => {
    expect(worktreeFolder('/Users/me/wt/', 'feature/login')).toBe('/Users/me/wt/feature-login');
    expect(worktreeFolder('/Users/me/wt', 'feat')).toBe('/Users/me/wt/feat');
  });

  it('joins a Windows path with a backslash', () => {
    expect(worktreeFolder('C:\\repos\\app.worktrees', 'feat/x')).toBe('C:\\repos\\app.worktrees\\feat-x');
  });

  it('turns the characters a Windows folder name can\'t hold into dashes', () => {
    expect(worktreeFolder('/wt', 'feat|x"y<z>:a?b*c')).toBe('/wt/feat-x-y-z-a-b-c');
  });

  it('is the bare folder name without a base path', () => {
    expect(worktreeFolder('', 'feat/x')).toBe('feat-x');
  });
});

describe('parentFolder', () => {
  it('drops the last segment with either separator', () => {
    expect(parentFolder('/a/b/feat')).toBe('/a/b');
    expect(parentFolder('C:\\a\\feat\\')).toBe('C:\\a');
    expect(parentFolder('feat')).toBe('');
  });

  it('keeps the root of a folder right under one', () => {
    expect(parentFolder('/wt')).toBe('/');
    expect(parentFolder('C:\\wt')).toBe('C:\\');
  });
});
