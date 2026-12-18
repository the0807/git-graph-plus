import { describe, it, expect } from 'vitest';
import { GitError } from '../git-error';

describe('GitError', () => {
  it('formats error message correctly', () => {
    const err = new GitError('not a git repo', 128, ['status']);
    expect(err.message).toContain('git status failed');
    expect(err.message).toContain('exit 128');
    expect(err.stderr).toBe('not a git repo');
    expect(err.exitCode).toBe(128);
  });
});
