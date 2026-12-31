import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as path from 'path';

// The commands are tested through what they hand to MainPanel (modals,
// reveals) and to GitService, with VS Code reduced to the calls they make.
const H = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  showModalWithPanel: vi.fn(),
  showConflictsWithPanel: vi.fn(),
  revealInGraph: vi.fn(),
  showErrorMessage: vi.fn(),
  showInformationMessage: vi.fn(),
  showWarningMessage: vi.fn(async (): Promise<string | undefined> => undefined),
  executeCommand: vi.fn(),
  refreshShowing: vi.fn(async (_repoPath: string) => {}),
  resolveDefaultWorktreePath: vi.fn(async () => '/repo-wt'),
  openRemoteInBrowser: vi.fn(async () => {}),
  openPullRequestPage: vi.fn(async () => {}),
  openStashInMultiDiff: vi.fn(async () => {}),
  writeText: vi.fn(async () => {}),
}));

vi.mock('vscode', () => ({
  commands: {
    registerCommand: (id: string, fn: (...args: unknown[]) => unknown) => {
      H.commands.set(id, fn);
      return { dispose() {} };
    },
    executeCommand: H.executeCommand,
  },
  window: {
    showErrorMessage: H.showErrorMessage,
    showInformationMessage: H.showInformationMessage,
    showWarningMessage: H.showWarningMessage,
  },
  env: { clipboard: { writeText: H.writeText } },
  Uri: { file: (fsPath: string) => ({ fsPath }) },
  l10n: { t: (id: string) => id },
}));

vi.mock('../../panels/MainPanel', () => ({
  MainPanel: {
    showModalWithPanel: H.showModalWithPanel,
    showConflictsWithPanel: H.showConflictsWithPanel,
    revealInGraph: H.revealInGraph,
    refreshShowing: H.refreshShowing,
  },
}));
vi.mock('../../utils/worktree-path', () => ({ resolveDefaultWorktreePath: H.resolveDefaultWorktreePath }));
vi.mock('../../utils/open-remote', () => ({ openRemoteInBrowser: H.openRemoteInBrowser, openPullRequestPage: H.openPullRequestPage }));
vi.mock('../../utils/stash-multi-diff', () => ({ openStashInMultiDiff: H.openStashInMultiDiff }));

import { registerSidebarCommands } from '../sidebar-commands';
import { setHostActions } from '../../host/host-actions';
import { vscodeHostActions } from '../../host/vscode-host-actions';
import { GitError } from '../../git/git-error';
import type { ShowModalPayload } from '../../utils/message-bus';
import { initL10n } from '../../utils/l10n';

setHostActions(vscodeHostActions);

initL10n(path.resolve(__dirname, '../../..'));

const git = {
  checkout: vi.fn(async () => {}),
  stashApply: vi.fn(async () => {}),
  getConflictFiles: vi.fn(async (): Promise<string[]> => []),
  removeRemote: vi.fn(async () => {}),
  searchByHash: vi.fn(async (): Promise<{ hash: string } | null> => null),
  worktreePrune: vi.fn(async () => {}),
};
const refreshSidebar = vi.fn();
let repoPath = '/repo';
let activeGit = git;
const extensionUri = { fsPath: '/ext' };

function run(id: string, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve(H.commands.get(id)!(...args));
}

beforeEach(() => {
  vi.clearAllMocks();
  H.commands.clear();
  repoPath = '/repo';
  activeGit = git;
  registerSidebarCommands({
    extensionUri: extensionUri as never,
    gitService: () => activeGit as never,
    repoPath: () => repoPath,
    refreshSidebar,
  });
});

describe('sidebar commands', () => {
  it('splits a remote branch by its known remote, even when the branch has slashes', async () => {
    await run('gitGraphPlus.deleteRemoteBranch', { branch: { name: 'my/fork/feat/x', remote: 'my/fork' } });
    expect(H.showModalWithPanel).toHaveBeenCalledWith(extensionUri, '/repo', { modal: 'deleteRemoteBranch', remote: 'my/fork', name: 'feat/x' });
  });

  it('checks out a tag by its full ref so a same-named branch cannot win', async () => {
    await run('gitGraphPlus.checkoutTag', { tag: { name: 'v1' } });
    expect(git.checkout).toHaveBeenCalledWith('refs/tags/v1');
    expect(refreshSidebar).toHaveBeenCalled();
  });

  it('applies only a stash the user picked', async () => {
    await run('gitGraphPlus.stashApply', undefined);
    expect(git.stashApply).not.toHaveBeenCalled();
    await run('gitGraphPlus.stashApply', { stash: { index: 2, hash: 'h2' } });
    expect(git.stashApply).toHaveBeenCalledWith('h2');
  });

  it('opens the conflict UI when a stash apply stops at conflicts', async () => {
    git.stashApply.mockRejectedValueOnce(new GitError('CONFLICT (content): Merge conflict in a.ts\n', 1, ['stash']));
    git.getConflictFiles.mockResolvedValueOnce(['a.ts']);
    await run('gitGraphPlus.stashApply', { stash: { index: 0, hash: 'h0' } });
    expect(H.showConflictsWithPanel).toHaveBeenCalledWith(extensionUri, '/repo');
  });

  it('reports a failed operation with the cleaned-up git error and skips the refresh', async () => {
    git.checkout.mockRejectedValueOnce(new GitError('error: pathspec did not match\n', 1, ['checkout']));
    await run('gitGraphPlus.checkoutBranch', { branch: { name: 'nope' } });
    expect(H.showErrorMessage).toHaveBeenCalledWith(expect.not.stringContaining('git checkout failed'));
    expect(refreshSidebar).not.toHaveBeenCalled();
    expect(H.showConflictsWithPanel).not.toHaveBeenCalled();
  });

  it('removes a remote only after the user confirms', async () => {
    await run('gitGraphPlus.removeRemote', { remote: { name: 'origin' } });
    expect(git.removeRemote).not.toHaveBeenCalled();
    H.showWarningMessage.mockResolvedValueOnce('Remove');
    await run('gitGraphPlus.removeRemote', { remote: { name: 'origin' } });
    expect(git.removeRemote).toHaveBeenCalledWith('origin');
  });

  it('stays with the repository it started on when the sidebar moves to another', async () => {
    const other = { ...git, removeRemote: vi.fn(async () => {}), getConflictFiles: vi.fn(async () => ['x']) };
    const moveAway = () => { repoPath = '/other'; activeGit = other; };
    H.showWarningMessage.mockImplementationOnce(async () => { moveAway(); return 'Remove'; });
    await run('gitGraphPlus.removeRemote', { remote: { name: 'origin' } });
    expect(git.removeRemote).toHaveBeenCalledWith('origin');
    expect(other.removeRemote).not.toHaveBeenCalled();
    expect(H.refreshShowing).toHaveBeenCalledWith('/repo');

    repoPath = '/repo';
    activeGit = git;
    H.resolveDefaultWorktreePath.mockImplementationOnce(async () => { moveAway(); return '/repo-wt'; });
    await run('gitGraphPlus.addWorktree');
    expect(H.showModalWithPanel).toHaveBeenLastCalledWith(extensionUri, '/repo', { modal: 'addWorktree', defaultPath: '/repo-wt' });

    repoPath = '/repo';
    activeGit = git;
    git.stashApply.mockImplementationOnce(async () => { moveAway(); throw new Error('conflict'); });
    git.getConflictFiles.mockResolvedValueOnce(['a.ts']);
    await run('gitGraphPlus.stashApply', { stash: { hash: 'h' } });
    expect(H.showConflictsWithPanel).toHaveBeenCalledWith(extensionUri, '/repo');
  });

  it('reveals a sidebar ref by its full hash when it can be resolved', async () => {
    git.searchByHash.mockResolvedValueOnce({ hash: 'abc1234full' });
    await run('gitGraphPlus.showRefInGraph', { hash: 'abc1234' });
    expect(H.revealInGraph).toHaveBeenCalledWith(extensionUri, '/repo', 'abc1234full');
    await run('gitGraphPlus.showRefInGraph', { hash: 'def5678' });
    expect(H.revealInGraph).toHaveBeenLastCalledWith(extensionUri, '/repo', 'def5678');
    await run('gitGraphPlus.showRefInGraph', {});
    expect(H.revealInGraph).toHaveBeenCalledTimes(2);
  });
});

describe('sidebar commands that open a modal', () => {
  const remoteBranch = { name: 'origin/feat/x', remote: 'origin' };
  const stash = { index: 1, message: 'WIP on main', hash: 'h1' };

  it("each opens its modal with the item's details", async () => {
    const cases: Array<[string, unknown, ShowModalPayload]> = [
      ['gitGraphPlus.fetch', undefined, { modal: 'fetch' }],
      ['gitGraphPlus.pull', undefined, { modal: 'pull' }],
      ['gitGraphPlus.pullWorktree', { worktree: { path: '/wt', branch: 'dev' } }, { modal: 'pull', branch: 'dev' }],
      ['gitGraphPlus.pullWorktree', { branch: { name: 'dev' } }, { modal: 'pull', branch: 'dev' }],
      ['gitGraphPlus.pullWorktree', { worktree: { path: '/wt', branch: '' } }, { modal: 'pull', branch: '' }],
      ['gitGraphPlus.push', undefined, { modal: 'push' }],
      ['gitGraphPlus.pushBranch', { branch: { name: 'dev' } }, { modal: 'push', branch: 'dev' }],
      ['gitGraphPlus.publishBranch', undefined, { modal: 'push' }],
      ['gitGraphPlus.createBranch', undefined, { modal: 'createBranch' }],
      ['gitGraphPlus.cleanUpBranches', undefined, { modal: 'cleanUpBranches' }],
      ['gitGraphPlus.stashSave', undefined, { modal: 'stashSave' }],
      ['gitGraphPlus.createTag', undefined, { modal: 'createTag' }],
      ['gitGraphPlus.manageRemotes', undefined, { modal: 'manageRemotes' }],
      ['gitGraphPlus.checkoutRemoteBranch', { branch: remoteBranch },
        { modal: 'checkoutRemote', remoteName: 'origin/feat/x', localName: 'feat/x' }],
      ['gitGraphPlus.mergeBranch', { branch: { name: 'dev' } }, { modal: 'mergeBranch', ref: 'refs/heads/dev' }],
      ['gitGraphPlus.mergeBranch', { tag: { name: 'v1' } }, { modal: 'mergeBranch', ref: 'refs/tags/v1' }],
      ['gitGraphPlus.pushTag', { tag: { name: 'v1' } }, { modal: 'pushTag', tagName: 'v1' }],
      ['gitGraphPlus.pushAllTags', undefined, { modal: 'pushAllTags' }],
      ['gitGraphPlus.showTagDetails', { tag: { name: 'v1' } }, { modal: 'tagDetails', tagName: 'v1' }],
      ['gitGraphPlus.mergeBranch', { branch: remoteBranch }, { modal: 'mergeBranch', ref: 'refs/remotes/origin/feat/x' }],
      ['gitGraphPlus.rebaseBranch', { branch: { name: 'dev' } }, { modal: 'rebaseBranch', ref: 'refs/heads/dev' }],
      ['gitGraphPlus.rebaseBranch', { branch: remoteBranch }, { modal: 'rebaseBranch', ref: 'refs/remotes/origin/feat/x' }],
      ['gitGraphPlus.setUpstream', { branch: { name: 'dev', upstream: 'origin/dev' } },
        { modal: 'setUpstream', branchName: 'dev', upstream: 'origin/dev' }],
      ['gitGraphPlus.removeWorktree', { branch: { name: 'dev' }, worktree: { path: '/wt', branch: 'dev' } },
        { modal: 'removeWorktree', path: '/wt', branch: 'dev' }],
      ['gitGraphPlus.deleteBranch', { branch: { name: 'dev' } }, { modal: 'deleteBranch', branchName: 'dev' }],
      ['gitGraphPlus.renameBranch', { branch: { name: 'dev' } }, { modal: 'renameBranch', branchName: 'dev' }],
      ['gitGraphPlus.deleteTag', { tag: { name: 'v1' } }, { modal: 'deleteTag', tagName: 'v1' }],
      ['gitGraphPlus.deleteRemoteTag', { tag: { name: 'v1' } }, { modal: 'deleteRemoteTag', tagName: 'v1' }],
      ['gitGraphPlus.stashPop', { stash }, { modal: 'stashPop', hash: 'h1', index: 1, message: 'WIP on main' }],
      ['gitGraphPlus.stashDrop', { stash }, { modal: 'stashDrop', hash: 'h1', index: 1, message: 'WIP on main' }],
      ['gitGraphPlus.stashBranch', { stash }, { modal: 'stashBranch', hash: 'h1', index: 1, message: 'WIP on main' }],
      ['gitGraphPlus.removeWorktree', { worktree: { path: '/wt', branch: 'dev' } },
        { modal: 'removeWorktree', path: '/wt', branch: 'dev' }],
    ];
    for (const [id, arg, payload] of cases) {
      H.showModalWithPanel.mockClear();
      await run(id, arg);
      expect(H.showModalWithPanel.mock.calls, id).toEqual([[extensionUri, '/repo', payload]]);
    }
  });

  it('do nothing without a sidebar item (command palette)', async () => {
    for (const id of [
      'gitGraphPlus.checkoutRemoteBranch', 'gitGraphPlus.deleteRemoteBranch', 'gitGraphPlus.mergeBranch', 'gitGraphPlus.rebaseBranch',
      'gitGraphPlus.deleteBranch', 'gitGraphPlus.renameBranch', 'gitGraphPlus.deleteTag',
      'gitGraphPlus.deleteRemoteTag', 'gitGraphPlus.stashPop', 'gitGraphPlus.stashDrop', 'gitGraphPlus.stashBranch',
      'gitGraphPlus.removeWorktree', 'gitGraphPlus.pullWorktree', 'gitGraphPlus.pushBranch', 'gitGraphPlus.pushTag', 'gitGraphPlus.showTagDetails', 'gitGraphPlus.setUpstream',
    ]) {
      await run(id, undefined);
      expect(H.showModalWithPanel, id).not.toHaveBeenCalled();
    }
  });

  it('names an unlabeled stash by its ref in the pop and drop modals', async () => {
    await run('gitGraphPlus.stashPop', { stash: { hash: 'h3', index: 3, message: '' } });
    expect(H.showModalWithPanel).toHaveBeenCalledWith(extensionUri, '/repo', { modal: 'stashPop', hash: 'h3', index: 3, message: 'stash@{3}' });
    await run('gitGraphPlus.stashDrop', { stash: { hash: 'h0', index: 0, message: '' } });
    expect(H.showModalWithPanel).toHaveBeenLastCalledWith(extensionUri, '/repo', { modal: 'stashDrop', hash: 'h0', index: 0, message: 'stash@{0}' });
  });

  it('prefills the add-worktree modal with the default path for the active repo', async () => {
    await run('gitGraphPlus.addWorktree');
    expect(H.resolveDefaultWorktreePath).toHaveBeenCalledWith(git, '/repo');
    expect(H.showModalWithPanel).toHaveBeenCalledWith(extensionUri, '/repo', { modal: 'addWorktree', defaultPath: '/repo-wt' });
  });

  it('starts the new worktree on the branch it was opened from', async () => {
    await run('gitGraphPlus.addWorktree', { branch: { name: 'dev' } });
    expect(H.showModalWithPanel).toHaveBeenCalledWith(extensionUri, '/repo', { modal: 'addWorktree', defaultPath: '/repo-wt', startPoint: 'dev' });
  });
});

describe('sidebar commands that run git directly', () => {
  it('refresh reloads both the sidebar and the open graph', async () => {
    await run('gitGraphPlus.refresh');
    expect(refreshSidebar).toHaveBeenCalled();
    expect(H.refreshShowing).toHaveBeenCalledWith('/repo');
  });

  it('pruneWorktrees runs git, refreshes the graph and confirms', async () => {
    await run('gitGraphPlus.pruneWorktrees');
    // The success message comes after the operation and both refreshes.
    await vi.waitFor(() => expect(H.showInformationMessage).toHaveBeenCalledWith('Pruned stale worktrees'));
    expect(git.worktreePrune).toHaveBeenCalled();
    expect(refreshSidebar).toHaveBeenCalled();
    expect(H.refreshShowing).toHaveBeenCalledWith('/repo');
  });

  it('copyBranchName copies a branch name, a remote one with its remote', async () => {
    await run('gitGraphPlus.copyBranchName', undefined);
    expect(H.writeText).not.toHaveBeenCalled();
    await run('gitGraphPlus.copyBranchName', { branch: { name: 'origin/feat', remote: 'origin' } });
    expect(H.writeText).toHaveBeenCalledWith('origin/feat');
    expect(H.showInformationMessage).toHaveBeenCalledWith('Copied to clipboard');
  });

  it('copyTagName copies the name and confirms, and does nothing without a tag item', async () => {
    await run('gitGraphPlus.copyTagName', undefined);
    expect(H.writeText).not.toHaveBeenCalled();
    await run('gitGraphPlus.copyTagName', { tag: { name: 'v1' } });
    expect(H.writeText).toHaveBeenCalledWith('v1');
    expect(H.showInformationMessage).toHaveBeenCalledWith('Copied to clipboard');
  });

  it('falls back to the short hash when resolving it fails', async () => {
    git.searchByHash.mockRejectedValueOnce(new Error('bad object'));
    await run('gitGraphPlus.showRefInGraph', { hash: 'abc1234' });
    expect(H.revealInGraph).toHaveBeenCalledWith(extensionUri, '/repo', 'abc1234');
  });

  it('reveals a clicked stash in the graph', async () => {
    await run('gitGraphPlus.showStashInGraph', { stash: { index: 0, hash: 'stashhash' } });
    expect(H.revealInGraph).toHaveBeenCalledWith(extensionUri, '/repo', 'stashhash');
    await run('gitGraphPlus.showStashInGraph', { stash: { index: 0 } });
    expect(H.revealInGraph).toHaveBeenCalledTimes(1);
  });
});

describe('sidebar commands that hand off to other tools', () => {
  it('opens a remote in the browser and reports a failure', async () => {
    await run('gitGraphPlus.openRemoteInBrowser', { remote: { name: 'origin' } });
    expect(H.openRemoteInBrowser).toHaveBeenCalledWith(git, 'origin');
    H.openRemoteInBrowser.mockRejectedValueOnce(new Error('no web URL'));
    await run('gitGraphPlus.openRemoteInBrowser', { remote: { name: 'origin' } });
    expect(H.showErrorMessage).toHaveBeenCalledWith('no web URL');
  });

  it('opens the pull request page of a local or remote branch, and reports a failure', async () => {
    await run('gitGraphPlus.createPullRequest', { branch: { name: 'my/fork/feat/x', remote: 'my/fork' } });
    expect(H.openPullRequestPage.mock.calls).toEqual([[git, 'feat/x', 'my/fork']]);
    await run('gitGraphPlus.createMergeRequest', { branch: { name: 'feat/x' } });
    expect(H.openPullRequestPage).toHaveBeenLastCalledWith(git, 'feat/x', undefined);
    H.openPullRequestPage.mockRejectedValueOnce(new Error('unknown host'));
    await run('gitGraphPlus.createPullRequest', { branch: { name: 'origin/x', remote: 'origin' } });
    expect(H.showErrorMessage).toHaveBeenCalledWith('unknown host');
  });

  it('opens a stash in the multi-diff editor only when it has a hash, and reports a failure', async () => {
    await run('gitGraphPlus.openStashInMultiDiff', { stash: { index: 0 } });
    expect(H.openStashInMultiDiff).not.toHaveBeenCalled();
    const stash = { index: 0, message: 'WIP', hash: 'h1' };
    H.openStashInMultiDiff.mockRejectedValueOnce(new Error('diff failed'));
    await run('gitGraphPlus.openStashInMultiDiff', { stash });
    expect(H.openStashInMultiDiff).toHaveBeenCalledWith(git, stash);
    expect(H.showErrorMessage).toHaveBeenCalledWith('diff failed');
  });

  it('opens a worktree in a new window, or reveals it in the OS file manager', async () => {
    await run('gitGraphPlus.openWorktree', { worktree: { path: '/wt' } });
    expect(H.executeCommand).toHaveBeenCalledWith('vscode.openFolder', { fsPath: '/wt' }, { forceNewWindow: true });
    await run('gitGraphPlus.openWorktreeInFileExplorer', { worktree: { path: '/wt' } });
    expect(H.executeCommand).toHaveBeenLastCalledWith('revealFileInOS', { fsPath: '/wt' });
    await run('gitGraphPlus.openWorktree', undefined);
    expect(H.executeCommand).toHaveBeenCalledTimes(2);
  });
});
