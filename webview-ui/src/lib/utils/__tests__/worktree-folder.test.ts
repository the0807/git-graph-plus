import { describe, it, expect } from 'vitest';
import { worktreeFolder, folderName, parentFolder } from '../worktree-folder';

describe('worktreeFolder', () => {
  it('puts the branch under the base path, slashes turned into dashes', () => {
    expect(worktreeFolder('/Users/me/wt/', 'feature/login')).toBe('/Users/me/wt/feature-login');
    expect(worktreeFolder('/Users/me/wt', 'feat')).toBe('/Users/me/wt/feat');
  });

  it('joins a Windows path with a backslash', () => {
    expect(worktreeFolder('C:\\repos\\app.worktrees', 'feat/x')).toBe('C:\\repos\\app.worktrees\\feat-x');
  });

  it('is the bare folder name without a base path', () => {
    expect(worktreeFolder('', 'feat/x')).toBe('feat-x');
  });
});

describe('folderName', () => {
  it('takes the last segment with either separator', () => {
    expect(folderName('/a/b/feat-x')).toBe('feat-x');
    expect(folderName('C:\\a\\feat-x\\')).toBe('feat-x');
    expect(folderName('feat')).toBe('feat');
  });
});

describe('parentFolder', () => {
  it('drops the last segment with either separator', () => {
    expect(parentFolder('/a/b/feat')).toBe('/a/b');
    expect(parentFolder('C:\\a\\feat\\')).toBe('C:\\a');
    expect(parentFolder('feat')).toBe('');
  });
});
