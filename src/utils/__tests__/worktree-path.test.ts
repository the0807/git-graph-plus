import { describe, it, expect, afterEach, vi } from 'vitest';
import { join } from 'path';
import { resolveDefaultWorktreePath } from '../worktree-path';
import { setLogSink } from '../log';
import type { WorktreeInfo } from '../../git/types';

const worktree = (path: string, isMain: boolean): WorktreeInfo =>
  ({ path, isMain, branch: '', hash: '', detached: false, locked: false, prunable: false });

// path.join gives the platform's separators, so build the expected path the same way.
const expected = join('/repos', 'project-worktrees');

afterEach(() => setLogSink(null));

describe('resolveDefaultWorktreePath', () => {
  it('bases the path on the main worktree, not the passed fallback', async () => {
    const gitService = {
      worktreeList: () => Promise.resolve([
        worktree('/repos/project', true),
        worktree('/repos/project-worktrees/feature', false),
      ]),
    };
    expect(await resolveDefaultWorktreePath(gitService, '/repos/project-worktrees/feature')).toBe(expected);
  });

  it('falls back to the given path, and logs why, when worktreeList throws', async () => {
    const sink = vi.fn();
    setLogSink(sink);
    const gitService = { worktreeList: () => Promise.reject(new Error('boom')) };
    expect(await resolveDefaultWorktreePath(gitService, '/repos/project')).toBe(expected);
    expect(sink).toHaveBeenCalledOnce();
  });

  it('falls back to the given path when there is no main worktree', async () => {
    const gitService = { worktreeList: () => Promise.resolve([] as WorktreeInfo[]) };
    expect(await resolveDefaultWorktreePath(gitService, '/repos/project')).toBe(expected);
  });
});
