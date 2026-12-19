import { describe, it, expect, vi } from 'vitest';

// A conflict the panel didn't cause: a merge or rebase run in a terminal
// (fakes: MainPanel.mocks.ts). The repo path is fake, so whether git left
// operation files behind is answered here.
vi.mock('vscode', async () => (await import('./MainPanel.mocks')).vscodeMock());
vi.mock('../../git/git-service', async orig => (await import('./MainPanel.mocks')).gitServiceMock(await orig()));
vi.mock('../../services/file-watcher', async () => (await import('./MainPanel.mocks')).fileWatcherMock());
vi.mock('../../services/repo-discovery', async () => (await import('./MainPanel.mocks')).repoDiscoveryMock());
vi.mock('../../services/vscode-git-bridge', async orig => (await import('./MainPanel.mocks')).gitBridgeMock(await orig()));
vi.mock('../../services/file-icon-theme', async () => (await import('./MainPanel.mocks')).fileIconThemeMock());
vi.mock('../../services/file-watcher-helpers', async orig => ({
  ...(await orig<typeof import('../../services/file-watcher-helpers')>()),
  mayHaveOperationInProgress: vi.fn(async () => true),
}));

import { MainPanel } from '../MainPanel';
import { postedOfType, dispatch, useMainPanelHarness } from './MainPanel.helpers';
import { H } from './MainPanel.mocks';

useMainPanelHarness();

describe('MainPanel and a conflict from outside the panel', () => {
  it('shows a conflict that was already there when the webview mounts', async () => {
    H.git.getConflictFiles.mockResolvedValue(['a.ts']);
    H.git.getOperationState.mockResolvedValue({ type: 'merge' });
    await dispatch({ type: 'getBranches' });
    await vi.waitFor(() => expect(postedOfType('conflictData')).toHaveLength(1));
    expect(postedOfType('conflictData')[0].payload).toEqual({ operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
  });

  it('shows a rebase already stopped at a conflict', async () => {
    H.git.getConflictFiles.mockResolvedValue(['b.ts']);
    H.git.getOperationState.mockResolvedValue({ type: 'rebase' });
    await dispatch({ type: 'getBranches' });
    await vi.waitFor(() => expect(postedOfType('conflictData').at(-1)?.payload).toMatchObject({ operation: 'rebase' }));
  });

  it('shows nothing when no operation is in progress', async () => {
    await dispatch({ type: 'getBranches' });
    await new Promise(r => setTimeout(r, 0));
    expect(postedOfType('conflictData')).toHaveLength(0);
    expect(postedOfType('operationPaused')).toHaveLength(0);
  });

  it('shows a cherry-pick left half way, and drops it once it is finished elsewhere', async () => {
    H.git.getOperationState.mockResolvedValue({ type: 'cherry-pick', betweenCommits: true });
    await dispatch({ type: 'getBranches' });
    await vi.waitFor(() => expect(postedOfType('operationPaused').at(-1)?.payload).toEqual({ operation: 'cherry-pick' }));
    H.git.getOperationState.mockResolvedValue({ type: null });
    await dispatch({ type: 'getBranches' });
    await vi.waitFor(() => expect(postedOfType('operationComplete')).toHaveLength(1));
  });

  it("shows the conflict of the repo the panel switches to", async () => {
    H.git.getConflictFiles.mockResolvedValue(['c.ts']);
    H.git.getOperationState.mockResolvedValue({ type: 'cherry-pick' });
    await MainPanel.currentPanel!.switchRepo('/other');
    expect(postedOfType('conflictData').at(-1)?.payload).toEqual({ operation: 'cherry-pick', files: [{ path: 'c.ts', resolved: false }] });
  });
});
