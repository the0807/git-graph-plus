import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as path from 'path';

// The commands are tested through what they hand to MainPanel (modals,
// reveals) and to GitService, with VS Code reduced to the calls they make.
const H = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  showModalWithPanel: vi.fn(),
  revealInGraph: vi.fn(),
  showErrorMessage: vi.fn(),
  showInformationMessage: vi.fn(),
  showWarningMessage: vi.fn(async (): Promise<string | undefined> => undefined),
}));

vi.mock('vscode', () => ({
  commands: {
    registerCommand: (id: string, fn: (...args: unknown[]) => unknown) => {
      H.commands.set(id, fn);
      return { dispose() {} };
    },
    executeCommand: vi.fn(),
  },
  window: {
    showErrorMessage: H.showErrorMessage,
    showInformationMessage: H.showInformationMessage,
    showWarningMessage: H.showWarningMessage,
  },
  Uri: { file: (fsPath: string) => ({ fsPath }) },
  l10n: { t: (id: string) => id },
}));

vi.mock('../../panels/MainPanel', () => ({
  MainPanel: { showModalWithPanel: H.showModalWithPanel, revealInGraph: H.revealInGraph, currentPanel: undefined },
}));

import { registerSidebarCommands } from '../sidebar-commands';
import { GitError } from '../../git/git-error';
import { initL10n } from '../../utils/l10n';

initL10n(path.resolve(__dirname, '../../..'));

const git = {
  checkout: vi.fn(async () => {}),
  stashApply: vi.fn(async () => {}),
  removeRemote: vi.fn(async () => {}),
  searchByHash: vi.fn(async (): Promise<{ hash: string } | null> => null),
};
const refreshSidebar = vi.fn();
const extensionUri = { fsPath: '/ext' };

function run(id: string, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve(H.commands.get(id)!(...args));
}

beforeEach(() => {
  vi.clearAllMocks();
  H.commands.clear();
  registerSidebarCommands({
    extensionUri: extensionUri as never,
    gitService: () => git as never,
    repoPath: () => '/repo',
    refreshSidebar,
  });
});

describe('sidebar commands', () => {
  it('splits a remote branch by its known remote, even when the branch has slashes', async () => {
    await run('gitGraphPlus.deleteRemoteBranch', { branch: { name: 'my/fork/feat/x', remote: 'my/fork' } });
    expect(H.showModalWithPanel).toHaveBeenCalledWith(extensionUri, { modal: 'deleteRemoteBranch', remote: 'my/fork', name: 'feat/x' });
  });

  it('checks out a tag by its full ref so a same-named branch cannot win', async () => {
    await run('gitGraphPlus.checkoutBranch', { tag: { name: 'v1' } });
    expect(git.checkout).toHaveBeenCalledWith('refs/tags/v1');
    expect(refreshSidebar).toHaveBeenCalled();
  });

  it('applies only a stash the user picked', async () => {
    await run('gitGraphPlus.stashApply', undefined);
    expect(git.stashApply).not.toHaveBeenCalled();
    await run('gitGraphPlus.stashApply', { stash: { index: 2 } });
    expect(git.stashApply).toHaveBeenCalledWith(2);
  });

  it('reports a failed operation with the cleaned-up git error and skips the refresh', async () => {
    git.checkout.mockRejectedValueOnce(new GitError('error: pathspec did not match\n', 1, ['checkout']));
    await run('gitGraphPlus.checkoutBranch', { branch: { name: 'nope' } });
    expect(H.showErrorMessage).toHaveBeenCalledWith(expect.not.stringContaining('git checkout failed'));
    expect(refreshSidebar).not.toHaveBeenCalled();
  });

  it('removes a remote only after the user confirms', async () => {
    await run('gitGraphPlus.removeRemote', { remote: { name: 'origin' } });
    expect(git.removeRemote).not.toHaveBeenCalled();
    H.showWarningMessage.mockResolvedValueOnce('Remove');
    await run('gitGraphPlus.removeRemote', { remote: { name: 'origin' } });
    expect(git.removeRemote).toHaveBeenCalledWith('origin');
  });

  it('reveals a sidebar ref by its full hash when it can be resolved', async () => {
    git.searchByHash.mockResolvedValueOnce({ hash: 'abc1234full' });
    await run('gitGraphPlus.showRefInGraph', { hash: 'abc1234' });
    expect(H.revealInGraph).toHaveBeenCalledWith(extensionUri, '/repo', 'abc1234full');
    await run('gitGraphPlus.showRefInGraph', { hash: 'def5678' });
    expect(H.revealInGraph).toHaveBeenLastCalledWith(extensionUri, '/repo', 'def5678');
  });
});
