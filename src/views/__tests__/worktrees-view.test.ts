import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { resolve } from 'path';
import { WorktreesViewProvider } from '../worktrees-view';
import { initL10n } from '../../utils/l10n';
import type { WorktreeInfo } from '../../git/types';
import { mockSvc, themeId } from './view-fixtures';

vi.mock('vscode', async () => (await import('./view-fixtures')).vscodeTreeMock());

describe('WorktreesViewProvider', () => {
  // The English bundle fills in the ids the vscode mock hands back.
  beforeAll(() => initL10n(resolve(__dirname, '../../..')));
  // A folder without a bundle: the other suites keep seeing bare ids.
  afterAll(() => initL10n(resolve(__dirname, 'no-such-dir')));

  it('labels the main worktree and shows a repo-relative path for linked ones', async () => {
    const worktreeList: WorktreeInfo[] = [
      { path: '/repo', branch: 'main', isMain: true, detached: false, locked: false, prunable: false, hash: 'h' },
      { path: '/repo/wt-feature', branch: 'feature', isMain: false, detached: false, locked: false, prunable: false, hash: 'h' },
    ];
    const items = await new WorktreesViewProvider(mockSvc({ worktreeList, rootPath: '/repo' })).getChildren();
    expect(items[0].label).toBe('main (main)');
    expect(themeId(items[0])).toBe('home');
    expect(items[1].label).toBe('feature');
    expect(items[1].description).toBe('./wt-feature');
  });

  it('shows a repo-relative path on Windows, where git writes / and the repo path has \\', async () => {
    const worktreeList: WorktreeInfo[] = [
      { path: 'C:/repo/wt', branch: 'x', isMain: false, detached: false, locked: false, prunable: false, hash: 'h' },
    ];
    const items = await new WorktreesViewProvider(mockSvc({ worktreeList, rootPath: 'c:\\repo' })).getChildren();
    expect(items[0].description).toBe('./wt');
  });

  it('shows a lock icon for a locked worktree', async () => {
    const worktreeList: WorktreeInfo[] = [
      { path: '/repo/wt', branch: 'x', isMain: false, detached: false, locked: true, prunable: false, hash: 'h' },
    ];
    const items = await new WorktreesViewProvider(mockSvc({ worktreeList })).getChildren();
    expect(themeId(items[0])).toBe('lock');
  });

  it('says in its tooltip where a worktree is, its branch and its state', async () => {
    const worktreeList: WorktreeInfo[] = [
      { path: '/repo/wt', branch: '', isMain: false, detached: true, locked: true, prunable: true, hash: 'h' },
    ];
    const items = await new WorktreesViewProvider(mockSvc({ worktreeList })).getChildren();
    expect(items[0].tooltip).toBe('Path: /repo/wt\nBranch: (detached)\nLocked\nCan be pruned');
  });
});
