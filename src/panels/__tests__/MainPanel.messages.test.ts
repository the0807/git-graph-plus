import { describe, it, expect, vi } from 'vitest';
import { resolve as resolvePath } from 'path';

// MainPanel's message routing and operation error handling (fakes: MainPanel.mocks.ts).
vi.mock('vscode', async () => (await import('./MainPanel.mocks')).vscodeMock());
vi.mock('../../git/git-service', async orig => (await import('./MainPanel.mocks')).gitServiceMock(await orig()));
vi.mock('../../services/file-watcher', async () => (await import('./MainPanel.mocks')).fileWatcherMock());
vi.mock('../../services/repo-discovery', async () => (await import('./MainPanel.mocks')).repoDiscoveryMock());
vi.mock('../../services/vscode-git-bridge', async orig => (await import('./MainPanel.mocks')).gitBridgeMock(await orig()));
vi.mock('../../services/file-icon-theme', async () => (await import('./MainPanel.mocks')).fileIconThemeMock());

import { MainPanel } from '../MainPanel';
import type { SentMessage } from '../../utils/log-transfer';
import { extUri, postedOfType, dispatch, useMainPanelHarness } from './MainPanel.helpers';
import { H } from './MainPanel.mocks';
import { commit } from '../../git/__tests__/commit-fixture';
import { GitError } from '../../git/git-service';
import { localRepoHost } from '../../git/local-repo-host';
import { RepoDiscoveryService } from '../../services/repo-discovery';
import type { RepoInfo } from '../../git/types';
import type { BisectState } from '../../git/types';

useMainPanelHarness();

describe('MainPanel message routing', () => {
  it('openRemoteInBrowser opens the remote\'s repository page', async () => {
    const vscode = await import('vscode');
    H.git.getRemoteWebSourceUrl.mockResolvedValue('git@github.com:acme/widgets.git');
    await dispatch({ type: 'openRemoteInBrowser', payload: { remote: 'origin' } });
    expect(H.git.getRemoteWebSourceUrl).toHaveBeenCalledWith('origin');
    const opened = (vscode.env.openExternal as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
    expect(String(opened)).toBe('https://github.com/acme/widgets');
  });

  it('setRemoteUrl routes to GitService and reports completion', async () => {
  await dispatch({ type: 'setRemoteUrl', payload: { name: 'gitlab', url: 'git@gitlab.com:a/b.git' } });
  expect(H.git.setRemoteUrl).toHaveBeenCalledWith('gitlab', 'git@gitlab.com:a/b.git');
  expect(postedOfType('operationComplete').some(m => m.payload?.operation === 'setRemoteUrl')).toBe(true);
});

it('getLog fetches log + branches and posts logData', async () => {
    H.git.log.mockResolvedValue([commit('aaaaaaa1'), commit('bbbbbbb2')]);
    await dispatch({ type: 'getLog', payload: {} });
    expect(H.git.log).toHaveBeenCalled();
    expect(H.git.branches).toHaveBeenCalled();
    const data = postedOfType('logData').at(-1)!;
    expect((data.payload!.commits as unknown[]).length).toBe(2);
    expect(data.payload!.hasMore).toBe(false);
  });

  it('sends only new commits, and all of them to a webview that starts over or lost a log', async () => {
    const sent = () => {
      const { payload } = H.panel!.webview.postMessage.mock.calls.map(c => c[0] as SentMessage).filter(m => m.type === 'logData').at(-1)!;
      return payload.commits.added.subjects.length;
    };
    H.git.log.mockImplementation(async () => [commit('aaaaaaa1'), commit('bbbbbbb2')]);
    await dispatch({ type: 'getLog', payload: {} });
    await dispatch({ type: 'getLog', payload: {} });
    expect(sent()).toBe(0);
    await dispatch({ type: 'webviewReady' });
    await dispatch({ type: 'getLog', payload: {} });
    expect(sent()).toBe(2);
    H.panel!.webview.postMessage.mockClear();
    await dispatch({ type: 'resendLog' });
    expect((postedOfType('fullRefresh').at(-1)!.payload!.logData as { commits: unknown[] }).commits).toHaveLength(2);
  });

  it("asks the remotes for their tags once for a push, with its refresh", async () => {
    H.git.tags.mockResolvedValue([{ name: 'v1', hash: 'a' }]);
    await MainPanel.currentPanel!.refreshAll();
    await vi.waitFor(() => expect(H.git.tagsOnRemotes).toHaveBeenCalledTimes(1));
    // The webview gets their names.
    expect(postedOfType('fullRefresh').at(-1)!.payload).toMatchObject({ branchData: { tags: ['v1'] } });
    H.git.tagsOnRemotes.mockClear();
    await dispatch({ type: 'push', payload: { remote: 'origin', branch: 'main', allTagsTo: 'origin' } });
    await new Promise(r => setTimeout(r, 0));
    expect(H.git.tagsOnRemotes).toHaveBeenCalledTimes(1);
  });

  it('getLog reports hasMore and trims to the requested limit', async () => {
    // Requesting limit 1 fetches limit+1; returning 2 means "there is more".
    H.git.log.mockResolvedValue([commit('a1'), commit('b2')]);
    await dispatch({ type: 'getLog', payload: { limit: 1 } });
    const data = postedOfType('logData').at(-1)!;
    expect(data.payload!.hasMore).toBe(true);
    expect((data.payload!.commits as unknown[]).length).toBe(1);
  });

  it('openFile opens through vscode.open so binary files (images) get their default editor', async () => {
    const vscode = await import('vscode');

    await dispatch({ type: 'openFile', payload: { file: 'assets/demo.gif', ref: '2222222' } });

    const openCall = (vscode.commands.executeCommand as ReturnType<typeof vi.fn>).mock.calls
      .find(c => c[0] === 'vscode.open');
    expect(openCall).toBeDefined();
    expect(openCall![1]).toEqual(expect.objectContaining({ fsPath: expect.stringContaining('demo.gif') }));
    expect(vscode.window.showTextDocument).not.toHaveBeenCalled();
  });

  it('openDiff for a commit builds the left URI from the resolved parent SHA, not the ~1 shorthand', async () => {
    const vscode = await import('vscode');
    H.git.resolveDiffBaseRef.mockResolvedValue('1111111111111111111111111111111111111111');

    await dispatch({ type: 'openDiff', payload: { file: 'doc.md', target: { hash: '2222222' } } });

    expect(H.git.resolveDiffBaseRef).toHaveBeenCalledWith('2222222');
    const diffCall = (vscode.commands.executeCommand as ReturnType<typeof vi.fn>).mock.calls
      .find(c => c[0] === 'vscode.diff')!;
    expect(diffCall).toBeDefined();
    const leftUri = diffCall[1] as { query: string };
    const leftRef = JSON.parse(leftUri.query).ref;
    expect(leftRef).toBe('1111111111111111111111111111111111111111');
    expect(leftRef).not.toContain('~1');
  });

  it('openDiff reads a renamed file\'s left side from its old path', async () => {
    const vscode = await import('vscode');
    H.git.resolveDiffBaseRef.mockResolvedValue('1111111111111111111111111111111111111111');
    H.git.fileExistsAtRef.mockResolvedValue(true);

    await dispatch({ type: 'openDiff', payload: { file: 'new.md', oldPath: 'old.md', target: { hash: '2222222' } } });

    expect(H.git.fileExistsAtRef).toHaveBeenCalledWith('1111111111111111111111111111111111111111', 'old.md');
    expect(H.git.fileExistsAtRef).toHaveBeenCalledWith('2222222', 'new.md');
    const diffCall = (vscode.commands.executeCommand as ReturnType<typeof vi.fn>).mock.calls
      .find(c => c[0] === 'vscode.diff')!;
    expect((diffCall[1] as { fsPath: string }).fsPath).toContain('old.md');
    expect((diffCall[2] as { fsPath: string }).fsPath).toContain('new.md');
  });

  it('openDiff checks both sides of a commit diff at once', async () => {
    H.git.resolveDiffBaseRef.mockResolvedValue('1111111111111111111111111111111111111111');
    const pending: Array<() => void> = [];
    H.git.fileExistsAtRef.mockImplementation(() => new Promise(r => { pending.push(() => r(true)); }));
    const done = dispatch({ type: 'openDiff', payload: { file: 'doc.md', target: { hash: '2222222' } } });
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending.forEach(release => release());
    await done;
  });

  it('openDiff for a file added in a commit diffs the empty tree against the commit (parent lacks it)', async () => {
    const vscode = await import('vscode');
    H.git.resolveDiffBaseRef.mockResolvedValue('1111111111111111111111111111111111111111');
    // The file exists at the commit but not at its parent (it was added there).
    H.git.fileExistsAtRef.mockImplementation(async (ref: string) => ref === '2222222');

    await dispatch({ type: 'openDiff', payload: { file: 'rebase-demo.txt', target: { hash: '2222222' } } });

    const diffCall = (vscode.commands.executeCommand as ReturnType<typeof vi.fn>).mock.calls
      .find(c => c[0] === 'vscode.diff')!;
    expect(diffCall).toBeDefined();
    const leftRef = JSON.parse((diffCall[1] as { query: string }).query).ref;
    const rightRef = JSON.parse((diffCall[2] as { query: string }).query).ref;
    expect(leftRef).toBe('4b825dc642cb6eb9a060e54bf8d69288fbee4904'); // empty tree (parent has no file)
    expect(rightRef).toBe('2222222');
  });

  it('openExternalDiff launches the difftool for the commit file', async () => {
    await dispatch({ type: 'openExternalDiff', payload: { file: 'assets/logo.bin', target: { hash: 'h1' } } });
    expect(H.git.openExternalDiff).toHaveBeenCalledWith({ hash: 'h1' }, 'assets/logo.bin', undefined);
  });

  it('openExternalDiff warns with setup guidance when no difftool is configured', async () => {
    const vscode = await import('vscode');
    H.git.openExternalDiff.mockResolvedValueOnce('none');

    await dispatch({ type: 'openExternalDiff', payload: { file: 'logo.bin', target: { hash: 'h1' } } });

    expect(vscode.window.showWarningMessage).toHaveBeenCalledWith('externalDiffToolNotConfigured');
    expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
  });

  it('openExternalDiff says a terminal-only difftool cannot open from here', async () => {
    const vscode = await import('vscode');
    H.git.openExternalDiff.mockResolvedValueOnce('terminal');
    await dispatch({ type: 'openExternalDiff', payload: { file: 'logo.bin', target: { hash: 'h1' } } });
    expect(vscode.window.showWarningMessage).toHaveBeenCalledWith('externalDiffToolTerminalOnly');
  });

  it('openExternalDiff shows an error notification when the launch fails', async () => {
    const vscode = await import('vscode');
    H.git.openExternalDiff.mockRejectedValueOnce(new Error('spawn git ENOENT'));

    await dispatch({ type: 'openExternalDiff', payload: { file: 'logo.bin', target: { hash: 'h1' } } });

    expect(vscode.window.showErrorMessage).toHaveBeenCalledWith('externalDiffFailed');
  });

  it('revealInExplorer shows a file in the file manager, or says it is not checked out', async () => {
    const vscode = await import('vscode');
    const exists = vi.spyOn(localRepoHost, 'exists').mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await dispatch({ type: 'revealInExplorer', payload: { file: 'src/app.ts' } });
    const reveals = () => vi.mocked(vscode.commands.executeCommand).mock.calls.filter(c => c[0] === 'revealFileInOS');
    expect(reveals()).toEqual([['revealFileInOS', expect.objectContaining({ fsPath: expect.stringMatching(/app\.ts$/) as string })]]);

    // A file of another branch: the file manager would do nothing, silently.
    await dispatch({ type: 'revealInExplorer', payload: { file: 'src/other.ts' } });
    expect(reveals()).toHaveLength(1);
    expect(vscode.window.showWarningMessage).toHaveBeenCalledWith('fileNotInWorkingTree');
    exists.mockRestore();
  });

  it('copyFilePath copies the absolute path, and says when no file is there', async () => {
    const vscode = await import('vscode');
    const exists = vi.spyOn(localRepoHost, 'exists').mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await dispatch({ type: 'copyFilePath', payload: { file: 'src/app.ts' } });
    expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith(resolvePath('/repo', 'src/app.ts'));
    expect(postedOfType('operationComplete').some(m => m.payload?.operation === 'copied')).toBe(true);
    expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();

    await dispatch({ type: 'copyFilePath', payload: { file: 'src/other.ts' } });
    expect(vscode.env.clipboard.writeText).toHaveBeenLastCalledWith(resolvePath('/repo', 'src/other.ts'));
    expect(vscode.window.showInformationMessage).toHaveBeenCalledWith('copiedPathNotInWorkingTree');
    exists.mockRestore();
  });

  it('getBranches posts branchData with all the sidebar collections', async () => {
    await dispatch({ type: 'getBranches' });
    const data = postedOfType('branchData').at(-1)!;
    expect(data.payload).toHaveProperty('head');
    expect(data.payload).toHaveProperty('branches');
    expect(data.payload).toHaveProperty('tags');
    expect(data.payload).toHaveProperty('worktrees');
  });

  // A bisect started or reset in a terminal must show/clear the banner too, so
  // every branch refresh reports the repository's own bisect state.
  it('getBranches reports the repository bisect state for the banner', async () => {
    const testing: BisectState = { phase: 'testing', current: 'abc1234', steps: 1 };
    H.git.bisectStatus.mockResolvedValue(testing);
    await dispatch({ type: 'getBranches' });
    expect(postedOfType('bisectState').at(-1)?.payload).toEqual({ state: testing });

    H.git.bisectStatus.mockResolvedValue(null);
    await dispatch({ type: 'getBranches' });
    expect(postedOfType('bisectState').at(-1)?.payload).toEqual({ state: null });
  });

  it('a full refresh (file watcher, after an operation) also reports the bisect state', async () => {
    const testing: BisectState = { phase: 'testing', current: 'abc1234', steps: 0 };
    H.git.bisectStatus.mockResolvedValue(testing);
    await dispatch({ type: 'merge', payload: { branch: 'feature' } });
    expect(postedOfType('fullRefresh').length).toBeGreaterThan(0);
    expect(postedOfType('bisectState').at(-1)?.payload).toEqual({ state: testing });
  });

  // The refresh after an operation joined a ref read the sidebar had started
  // midway through it, and drew the refs from before the operation.
  it('a refresh reads the refs afresh instead of joining a read already running', async () => {
    H.git.invalidateReads.mockClear();
    await dispatch({ type: 'merge', payload: { branch: 'feature' } });
    expect(H.git.invalidateReads).toHaveBeenCalled();
    const invalidatedAt = H.git.invalidateReads.mock.invocationCallOrder[0];
    expect(H.git.branches.mock.invocationCallOrder.some(n => n > invalidatedAt)).toBe(true);
  });

  it('includes repositories already discovered by VS Code Git in the repo list scan', async () => {
    H.gitApiRepos = ['/workspace/apps/deep/repo-b'];
    H.repos = [
      { path: '/repo', name: 'repo', type: 'root' },
      { path: '/workspace/apps/deep/repo-b', name: 'repo-b', type: 'root' },
    ];

    await dispatch({ type: 'getRepoList' });

    expect(RepoDiscoveryService.discoverRepos).toHaveBeenLastCalledWith(
      expect.arrayContaining(['/workspace/apps/deep/repo-b']),
    );
    const data = postedOfType('repoList').at(-1)!;
    const repoPaths = (data.payload!.repos as Array<{ path: string }>).map(repo => repo.path);
    expect(repoPaths).toContain('/workspace/apps/deep/repo-b');
  });

  it('logs a failed repo scan instead of dropping it silently', async () => {
    vi.mocked(RepoDiscoveryService.discoverRepos).mockRejectedValueOnce(new Error('EMFILE'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await dispatch({ type: 'getRepoList', payload: { rescan: true } });
      expect(warn).toHaveBeenCalledWith('Git Graph+: listing the repositories failed: EMFILE');
    } finally {
      warn.mockRestore();
    }
  });

  it("the webview's repo-list request reuses discovery; a manual refresh rescans", async () => {
    vi.mocked(RepoDiscoveryService.clearCache).mockClear();
    await dispatch({ type: 'getRepoList' });
    expect(RepoDiscoveryService.clearCache).not.toHaveBeenCalled();
    await dispatch({ type: 'getRepoList', payload: { rescan: true } });
    expect(RepoDiscoveryService.clearCache).toHaveBeenCalledTimes(1);
    expect(postedOfType('repoList')).not.toHaveLength(0);
  });

  it('getCommitDiff posts the file list for the commit', async () => {
    H.git.showCommitFiles.mockResolvedValue([{ path: 'a.ts', status: 'M' }]);
    await dispatch({ type: 'getCommitDiff', payload: { hash: 'h1' } });
    expect(H.git.showCommitFiles).toHaveBeenCalledWith('h1');
    const data = postedOfType('commitDiffData').at(-1)!;
    expect(data.payload!.hash).toBe('h1');
  });

  it('deletes the source after a squash merge with -D, since git sees it as unmerged', async () => {
    await dispatch({ type: 'merge', payload: { branch: 'refs/heads/feature', squash: true, deleteSource: true } });
    expect(H.git.deleteBranch).toHaveBeenCalledWith('feature', true);
    await dispatch({ type: 'merge', payload: { branch: 'other', deleteSource: true } });
    expect(H.git.deleteBranch).toHaveBeenLastCalledWith('other', undefined);
  });

  it('merge calls GitService.merge then refreshes the whole view', async () => {
    await dispatch({ type: 'merge', payload: { branch: 'feature' } });
    expect(H.git.merge).toHaveBeenCalledWith('feature', expect.anything());
    expect(postedOfType('operationComplete').length).toBeGreaterThan(0);
    expect(postedOfType('fullRefresh').length).toBeGreaterThan(0);
  });

  it('push without remote/branch routes through pushCurrentBranch (upstream case, #97)', async () => {
    await dispatch({ type: 'push', payload: {} });
    expect(H.git.push).not.toHaveBeenCalled();
    expect(H.git.pushCurrentBranch).toHaveBeenCalledWith({ force: undefined });
    expect(postedOfType('operationComplete').some(m => m.payload?.operation === 'push')).toBe(true);
  });

  it('push with an explicit remote/branch calls push directly', async () => {
    await dispatch({ type: 'push', payload: { remote: 'origin', branch: 'feature', setUpstream: true } });
    expect(H.git.pushCurrentBranch).not.toHaveBeenCalled();
    expect(H.git.push).toHaveBeenCalledWith('origin', 'feature', { force: undefined, setUpstream: true });
  });

  it('push with a commit pushes only up to that commit', async () => {
    await dispatch({ type: 'push', payload: { commit: 'abc123', remote: 'fork', force: 'with-lease' } });
    expect(H.git.push).not.toHaveBeenCalled();
    expect(H.git.pushCurrentBranch).not.toHaveBeenCalled();
    expect(H.git.pushCommit).toHaveBeenCalledWith('abc123', 'fork', { force: 'with-lease' });
  });

  it('predictCherryPickConflicts replies with a conflictPrediction carrying the requestId', async () => {
    await dispatch({ type: 'predictCherryPickConflicts', payload: { commits: ['a1', 'b2'], requestId: 'r1' } });
    expect(H.git.predictCherryPickConflicts).toHaveBeenCalledWith(['a1', 'b2'], { signal: expect.any(AbortSignal) });
    expect(postedOfType('conflictPrediction').at(-1)!.payload).toEqual({ hasConflict: true, files: ['a.ts'], requestId: 'r1' });
  });

  it('cancelConflictPrediction aborts the running prediction and drops its answer', async () => {
    let signal: AbortSignal | undefined;
    let finish = () => {};
    H.git.predictCherryPickConflicts.mockImplementationOnce((_commits: string[], opts?: { signal?: AbortSignal }) => {
      signal = opts?.signal;
      return new Promise(resolve => { finish = () => resolve({ hasConflict: false, files: [] }); });
    });
    const before = postedOfType('conflictPrediction').length;
    const pending = dispatch({ type: 'predictCherryPickConflicts', payload: { commits: ['a1'], requestId: 'r2' } });
    await vi.waitFor(() => expect(signal).toBeDefined());
    await dispatch({ type: 'cancelConflictPrediction', payload: { requestId: 'r2' } });
    expect(signal!.aborted).toBe(true);
    finish();
    await pending;
    expect(postedOfType('conflictPrediction')).toHaveLength(before);
  });

  it("stops the old repo's conflict prediction on a repo switch", async () => {
    H.repos = [{ path: '/repo', name: 'repo', type: 'root' }, { path: '/other', name: 'other', type: 'root' }];
    let signal: AbortSignal | undefined;
    let finish = () => {};
    H.git.predictCherryPickConflicts.mockImplementationOnce((_commits: string[], opts?: { signal?: AbortSignal }) => {
      signal = opts?.signal;
      return new Promise(resolve => { finish = () => resolve({ hasConflict: true, files: ['a.ts'] }); });
    });
    const before = postedOfType('conflictPrediction').length;
    const pending = dispatch({ type: 'predictCherryPickConflicts', payload: { commits: ['a1'], requestId: 'r3' } });
    await vi.waitFor(() => expect(signal).toBeDefined());
    await MainPanel.currentPanel!.switchRepo('/other');
    expect(signal!.aborted).toBe(true);
    finish();
    await pending;
    expect(postedOfType('conflictPrediction')).toHaveLength(before);
  });

  describe('when the panel moves to another repository during an operation', () => {
    /** Holds `method` open, switches the panel to /other, then lets it end. */
    async function switchDuring(method: string, message: unknown, end: () => Promise<unknown> = async () => undefined) {
      let release = () => {};
      const held = new Promise<void>(resolve => { release = resolve; });
      H.git[method].mockImplementationOnce(async () => { await held; return end(); });
      const running = dispatch(message);
      await vi.waitFor(() => expect(H.git[method]).toHaveBeenCalled());
      const { gitService: old } = MainPanel.currentPanel!;
      await MainPanel.currentPanel!.switchRepo('/other');
      const current = MainPanel.currentPanel!.gitService;
      // Each repository has its own service; the fakes share their methods.
      const inNew = vi.fn();
      for (const key of ['checkout', 'stashPop', 'deleteBranch', 'merge']) {
        Object.defineProperty(current, key, { value: inNew });
      }
      expect(old).not.toBe(current);
      release();
      await running;
      return inNew;
    }

    it('finishes in the repository it began in', async () => {
      const inNew = await switchDuring('merge', { type: 'merge', payload: { branch: 'feat', deleteSource: true } }, async () => 'merged');
      expect(H.git.deleteBranch).toHaveBeenCalledWith('feat', undefined);
      expect(inNew).not.toHaveBeenCalled();
      expect(postedOfType('operationComplete').at(-1)!.payload).toEqual({ operation: 'merge' });
    });

    it('puts the stashed changes back where they were made', async () => {
      H.git.stashTop.mockResolvedValueOnce(null).mockResolvedValueOnce('s1');
      const inNew = await switchDuring('checkout', { type: 'checkout', payload: { ref: 'main', localChanges: 'stash' } },
        () => Promise.reject(new Error('checkout failed')));
      expect(H.git.stashPop).toHaveBeenCalledWith('s1');
      expect(inNew).not.toHaveBeenCalled();
    });

    it('reports a failure without showing the old conflict or not-a-repo state in the new one', async () => {
      H.git.getConflictFiles.mockResolvedValue([]);
      await switchDuring('merge', { type: 'merge', payload: { branch: 'feat' } },
        () => Promise.reject(new GitError('fatal: not a git repository\n', 128, ['merge'])));
      expect(postedOfType('notGitRepo')).toHaveLength(0);
      expect(postedOfType('error')).toHaveLength(1);
    });

    it("drops the old repository's data", async () => {
      await switchDuring('searchByHash', { type: 'getCommitData', payload: { hash: 'a1' } }, async () => ({ hash: 'a1' }));
      expect(postedOfType('commitData')).toHaveLength(0);
    });
  });

  it('checkout with stash stashes before checking out', async () => {
    await dispatch({ type: 'checkout', payload: { ref: 'main', localChanges: 'stash' } });
    expect(H.git.stashSave).toHaveBeenCalled();
    expect(H.git.checkout).toHaveBeenCalledWith('main', expect.anything());
  });

  describe('a checkout in the loaded graph', () => {
    const branch = (name: string, current = false) => ({ name, current, ahead: 0, behind: 0, hash: name });
    const load = async () => {
      H.git.log.mockResolvedValue([
        commit('b', ['a'], [{ type: 'branch', name: 'topic' }]), commit('a', [], [{ type: 'head', name: 'main' }]),
      ] as never);
      H.git.branches.mockResolvedValue([branch('main', true), branch('topic')] as never);
      await dispatch({ type: 'getLog', payload: { limit: 50 } });
    };

    it('shows HEAD on its new branch before the refresh reads the log', async () => {
      await load();
      await dispatch({ type: 'checkout', payload: { ref: 'topic' } });
      const [moved] = postedOfType('headMoved');
      expect(moved.payload).toMatchObject({
        logData: { commits: [{ hash: 'b', refs: [{ type: 'head', name: 'topic' }] }, { hash: 'a', refs: [{ type: 'branch', name: 'main' }] }] },
        branches: [{ name: 'main', current: false }, { name: 'topic', current: true }],
        head: { detached: false, hash: 'b' },
      });
      expect(postedOfType('fullRefresh').length).toBeGreaterThan(0);
    });

    it('still says that a log failed when it was asked for before the checkout', async () => {
      await load();
      // Load more is running, so the webview leaves the moved HEAD to the refresh.
      let release!: (commits: never) => void;
      H.git.log.mockReturnValueOnce(new Promise(resolve => { release = resolve; }) as never);
      const more = dispatch({ type: 'getLog', payload: { limit: 100 } });
      H.git.log.mockRejectedValueOnce(new Error('git failed'));
      await dispatch({ type: 'checkout', payload: { ref: 'topic' } });
      release([] as never);
      await more;
      expect(postedOfType('headMoved')).toHaveLength(1);
      expect(postedOfType('error').map(m => m.payload)).toEqual([{ message: 'git failed', source: 'getLog' }]);
    });

    it('leaves it to the refresh when the checkout pulls', async () => {
      await load();
      await dispatch({ type: 'checkout', payload: { ref: 'topic', pullAfter: true } });
      expect(postedOfType('headMoved')).toHaveLength(0);
      expect(postedOfType('fullRefresh').length).toBeGreaterThan(0);
    });
  });

  it('rejects switchRepo to a path outside the discovered repo list', async () => {
    await new Promise(r => setTimeout(r, 0)); // let sendRepoList populate cachedRepos
    await dispatch({ type: 'switchRepo', payload: { path: '/somewhere/else' } });
    expect(postedOfType('error').length).toBeGreaterThan(0);
  });

  it('posts a repoList that includes the active repo when SCM switches to one discovery missed (issue #96)', async () => {
    await new Promise(r => setTimeout(r, 0)); // let sendRepoList populate cachedRepos
    // The extension-driven switch (VS Code SCM focus change) bypasses the
    // webview allow-list, so the target can be absent from the discovered list.
    await MainPanel.currentPanel!.switchRepo('/deep/repo-b');

    const list = postedOfType('repoList').at(-1)!;
    const repos = list.payload!.repos as Array<{ path: string; name: string }>;
    expect(list.payload!.active).toBe('/deep/repo-b');
    expect(repos.some(r => r.path === '/deep/repo-b')).toBe(true);
    expect(repos.find(r => r.path === '/deep/repo-b')!.name).toBe('repo-b');
  });

  it('keeps a repo the Source Control view switched to while the workspace was being scanned', async () => {
    await new Promise(r => setTimeout(r, 0));
    let finishScan!: (repos: RepoInfo[]) => void;
    vi.mocked(RepoDiscoveryService.discoverRepos).mockReturnValueOnce(new Promise(r => { finishScan = r; }));
    const scan = dispatch({ type: 'getRepoList', payload: { rescan: true } });
    await vi.waitFor(() => expect(finishScan).toBeDefined());

    await MainPanel.currentPanel!.switchRepo('/deep/repo-b');
    finishScan([{ path: '/repo', name: 'repo', type: 'root' }]);
    await scan;

    expect(MainPanel.currentPanel!.repoPath).toBe('/deep/repo-b');
    const list = postedOfType('repoList').at(-1)!;
    expect(list.payload!.active).toBe('/deep/repo-b');
    expect((list.payload!.repos as Array<{ path: string }>).map(r => r.path)).toEqual(['/repo', '/deep/repo-b']);
  });

  it('starts no watcher when it was closed while the workspace was being scanned', async () => {
    await new Promise(r => setTimeout(r, 0));
    let finishScan!: (repos: RepoInfo[]) => void;
    vi.mocked(RepoDiscoveryService.discoverRepos).mockReturnValueOnce(new Promise(r => { finishScan = r; }));
    const scan = dispatch({ type: 'getRepoList', payload: { rescan: true } });
    await vi.waitFor(() => expect(finishScan).toBeDefined());

    (MainPanel.currentPanel as unknown as { dispose(): void }).dispose();
    H.watcherOnChange = null;
    finishScan([{ path: '/repo-b', name: 'repo-b', type: 'root' }]);
    await scan;

    expect(H.watcherOnChange).toBeNull();
  });

  it('notifies repo-bound tabs when switching repositories', async () => {
    H.repos = [
      { path: '/repo', name: 'repo', type: 'root' },
      { path: '/repo-b', name: 'repo-b', type: 'nested' },
    ];
    await dispatch({ type: 'getRepoList' });

    await dispatch({ type: 'switchRepo', payload: { path: '/repo-b' } });

    expect(postedOfType('repoChanged').some(m => m.payload?.what === 'repo')).toBe(true);
  });

  it('accepts a switchRepo path spelled differently (Windows separators, drive case)', async () => {
    H.repos = [
      { path: 'C:/work/repo', name: 'repo', type: 'root' },
      { path: 'C:/work/repo-b', name: 'repo-b', type: 'nested' },
    ];
    await dispatch({ type: 'getRepoList' });

    await dispatch({ type: 'switchRepo', payload: { path: 'c:\\work\\repo-b' } });

    expect(postedOfType('error')).toHaveLength(0);
    expect(postedOfType('repoList').at(-1)!.payload!.active).toBe('C:/work/repo-b');
  });
});

describe('MainPanel openConflictFile honours git.mergeEditor', () => {
  const openConflict = () => dispatch({ type: 'openConflictFile', payload: { file: 'src/conflict.ts' } });

  it('opens a normal text editor (no merge editor) when git.mergeEditor is false', async () => {
    const vscode = await import('vscode');
    H.config['git.mergeEditor'] = false;

    await openConflict();

    expect(vscode.window.showTextDocument).toHaveBeenCalledWith(
      expect.objectContaining({ fsPath: expect.stringContaining('conflict.ts') }),
    );
    expect(vscode.commands.executeCommand).not.toHaveBeenCalledWith('git.openMergeEditor', expect.anything());
  });

  it('uses the merge editor when git.mergeEditor is true', async () => {
    const vscode = await import('vscode');
    H.config['git.mergeEditor'] = true;

    await openConflict();

    expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
      'git.openMergeEditor',
      expect.objectContaining({ fsPath: expect.stringContaining('conflict.ts') }),
    );
    expect(vscode.window.showTextDocument).not.toHaveBeenCalled();
  });

  it('defaults to the merge editor when git.mergeEditor is unset', async () => {
    const vscode = await import('vscode');

    await openConflict();

    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('git.openMergeEditor', expect.anything());
    expect(vscode.window.showTextDocument).not.toHaveBeenCalled();
  });

  it('falls back to a normal editor when the merge editor command fails', async () => {
    const vscode = await import('vscode');
    (vscode.commands.executeCommand as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('merge editor unavailable'));

    await openConflict();

    expect(vscode.window.showTextDocument).toHaveBeenCalled();
  });
});

describe('MainPanel error handling', () => {
  it('posts notGitRepo when git reports "not a git repository"', async () => {
    H.git.log.mockRejectedValue(new GitError('fatal: not a git repository', 128, ['log']));
    await dispatch({ type: 'getLog', payload: {} });
    expect(postedOfType('notGitRepo').length).toBeGreaterThan(0);
  });

  it('surfaces a plain error when a mutation fails without a conflict', async () => {
    H.git.merge.mockRejectedValue(new GitError('fatal: some failure', 1, ['merge']));
    H.git.getConflictFiles.mockResolvedValue([]);
    await dispatch({ type: 'merge', payload: { branch: 'x' } });
    expect(postedOfType('error').length).toBeGreaterThan(0);
  });

  it('answers a failed conflict prediction with unknown, not an error', async () => {
    H.git.predictCherryPickConflicts.mockRejectedValue(new GitError('fatal: bad object', 128, ['merge-tree']));
    await dispatch({ type: 'predictCherryPickConflicts', payload: { commits: ['a1'], requestId: 'r1' } });
    const reply = postedOfType('conflictPrediction').at(-1)!;
    expect(reply.payload).toMatchObject({ hasConflict: false, unknown: true, requestId: 'r1' });
    expect(postedOfType('error')).toHaveLength(0);
  });

  it('picks the auth hint from the remote the failed op named, not origin', async () => {
    H.git.fetch.mockRejectedValue(new GitError('fatal: Authentication failed for x', 128, ['fetch']));
    await dispatch({ type: 'fetch', payload: { remote: 'upstream' } });
    expect(H.git.getRemoteUrl).toHaveBeenCalledWith('upstream');
  });

  it('shows a localized hint for the remote\'s transport', async () => {
    const vscode = await import('vscode');
    H.git.fetch.mockRejectedValue(new GitError('fatal: Authentication failed for x', 128, ['fetch']));
    H.git.getRemoteUrl.mockResolvedValue('git@github.com:o/r.git');
    await dispatch({ type: 'fetch', payload: { remote: 'origin' } });
    // The l10n mock returns message ids, so the hint shows as its id.
    expect(vscode.window.showErrorMessage).toHaveBeenCalledWith(
      'authFailedSsh\n→ authHintSsh', 'openTerminal', 'showError',
    );
  });

  it('picks the auth hint from the current branch upstream when no remote is named', async () => {
    H.git.pull.mockRejectedValue(new GitError('fatal: Authentication failed for x', 128, ['pull']));
    H.git.branches.mockResolvedValue([{ name: 'main', current: true, upstream: 'fork/main', ahead: 0, behind: 0, hash: 'h' }]);
    H.git.remotes.mockResolvedValue([{ name: 'origin' }, { name: 'fork' }]);
    await dispatch({ type: 'pull', payload: {} });
    expect(H.git.getRemoteUrl).toHaveBeenCalledWith('fork');
  });

  it('posts conflictData when a failing mutation leaves conflicted files', async () => {
    const vscode = await import('vscode');
    H.git.merge.mockRejectedValue(new GitError('', 1, ['merge'], 'CONFLICT (content): Merge conflict in a.ts\nAutomatic merge failed; fix conflicts and then commit the result.\n'));
    H.git.getConflictFiles.mockResolvedValue(['a.ts']);
    H.git.getOperationState.mockResolvedValue({ type: 'merge' });
    await dispatch({ type: 'merge', payload: { branch: 'x' } });
    const data = postedOfType('conflictData').at(-1)!;
    expect(data.payload!.operation).toBe('merge');
    expect((data.payload!.files as unknown[]).length).toBe(1);
    // The conflict UI explains it: no error toast, Source Control comes forward.
    expect(postedOfType('error')).toHaveLength(0);
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('workbench.view.scm');
  });

  it('showConflictsWithPanel opens the conflict UI for a conflict hit outside the panel', async () => {
    H.git.getConflictFiles.mockResolvedValue(['a.ts']);
    H.git.getOperationState.mockResolvedValue({ type: null });
    await dispatch({ type: 'getBranches' }); // the webview has mounted
    MainPanel.showConflictsWithPanel(extUri, '/repo');
    await vi.waitFor(() => expect(postedOfType('conflictData')).toHaveLength(1));
    expect(postedOfType('conflictData')[0].payload!.operation).toBe('local-changes');
  });

  it('names a squash merge conflict as a squash, and a stash conflict (no operation) as local changes', async () => {
    const stopped = new GitError('', 1, ['merge'], 'CONFLICT (content): Merge conflict in a.ts\n');
    H.git.merge.mockRejectedValue(stopped);
    H.git.getConflictFiles.mockResolvedValue(['a.ts']);
    H.git.getOperationState.mockResolvedValue({ type: 'squash' });
    await dispatch({ type: 'merge', payload: { branch: 'x', squash: true } });
    expect(postedOfType('conflictData').at(-1)!.payload!.operation).toBe('squash');

    H.git.getOperationState.mockResolvedValue({ type: null });
    await dispatch({ type: 'merge', payload: { branch: 'x' } });
    expect(postedOfType('conflictData').at(-1)!.payload!.operation).toBe('local-changes');
  });

  it('refreshes after a checkout whose follow-up pull failed: the branch did change', async () => {
    H.git.pull.mockRejectedValue(new GitError('fatal: no tracking information', 1, ['pull']));
    const before = postedOfType('fullRefresh').length;
    await dispatch({ type: 'checkout', payload: { ref: 'other', pullAfter: true } });
    expect(postedOfType('error').at(-1)!.payload!.source).toBe('checkout');
    expect(postedOfType('fullRefresh').length).toBe(before + 1);
  });

  it('refreshes after an undo that failed: a hook can fail once the branch has changed', async () => {
    H.git.undo.mockRejectedValueOnce(new GitError('hook failed', 1, ['checkout']));
    const before = postedOfType('fullRefresh').length;
    await dispatch({ type: 'undo', payload: { plan: { kind: 'checkout', message: 'm', from: 'a', to: 'main', detached: false } } });
    expect(postedOfType('error').at(-1)!.payload!.source).toBe('undo');
    expect(postedOfType('fullRefresh').length).toBe(before + 1);
  });

  it('shows the conflict of local changes carried over by an operation that itself succeeded', async () => {
    H.git.getConflictFiles.mockResolvedValue(['a.ts']);
    H.git.getOperationState.mockResolvedValue({ type: null });
    for (const message of [
      { type: 'checkout', payload: { ref: 'other', localChanges: 'keep' } },
      { type: 'pull', payload: { stash: true } },
      { type: 'rebase', payload: { onto: 'main', autostash: true } },
      { type: 'merge', payload: { branch: 'x' } },
      { type: 'continueOperation' },
    ]) {
      const before = postedOfType('conflictData').length;
      await dispatch(message);
      expect(postedOfType('conflictData').length, message.type).toBeGreaterThan(before);
    }
    expect(postedOfType('conflictData').at(-1)!.payload).toEqual({ operation: 'local-changes', files: [{ path: 'a.ts', resolved: false }] });
  });

  it('scrolls the graph to HEAD when a rebase stops at a conflict, not a merge', async () => {
    const stopped = (op: string) => new GitError('', 1, [op], 'CONFLICT (content): Merge conflict in a.ts\n');
    const showHead = () => (postedOfType('fullRefresh').at(-1)!.payload as { showHead?: string }).showHead;
    H.git.getConflictFiles.mockResolvedValue(['a.ts']);

    H.git.rebase.mockRejectedValue(stopped('rebase'));
    H.git.getOperationState.mockResolvedValue({ type: 'rebase' });
    await dispatch({ type: 'rebase', payload: { onto: 'main' } });
    expect(showHead()).toBe('scroll');

    H.git.merge.mockRejectedValue(stopped('merge'));
    H.git.getOperationState.mockResolvedValue({ type: 'merge' });
    await dispatch({ type: 'merge', payload: { branch: 'x' } });
    expect(showHead()).toBeUndefined();
  });

  it('still shows a failure that an unresolved conflict did not cause', async () => {
    const vscode = await import('vscode');
    H.git.checkout.mockRejectedValue(new GitError('error: you need to resolve your current index first\na.ts: needs merge\n', 1, ['checkout']));
    H.git.getConflictFiles.mockResolvedValue(['a.ts']);
    H.git.getOperationState.mockResolvedValue({ type: 'merge' });
    await dispatch({ type: 'checkout', payload: { ref: 'main' } });
    expect(postedOfType('error').at(-1)!.payload!.source).toBe('checkout');
    expect(vscode.commands.executeCommand).not.toHaveBeenCalledWith('workbench.view.scm');
  });
});

describe('MainPanel continueOperation', () => {
  it('reports completion once git has no operation in progress', async () => {
    H.git.getOperationState.mockResolvedValue({ type: null });
    await dispatch({ type: 'continueOperation' });
    expect(H.git.continueOperation).toHaveBeenCalled();
    expect(postedOfType('operationComplete').at(-1)!.payload).toEqual({ operation: 'continue' });
    expect(postedOfType('operationPaused')).toHaveLength(0);
  });

  it('reports a pause, not success, when the rebase stops at the next edit step', async () => {
    H.git.getOperationState.mockResolvedValue({ type: 'rebase' });
    await dispatch({ type: 'continueOperation' });
    expect(postedOfType('operationPaused').at(-1)!.payload).toEqual({ operation: 'rebase' });
    expect(postedOfType('operationComplete').filter(m => m.payload!.operation === 'continue')).toHaveLength(0);
  });

  it('reports the next conflict instead of success when continuing hits one', async () => {
    H.git.continueOperation.mockRejectedValueOnce(new GitError('error: could not apply b1... edit b\n', 1, ['rebase'], 'CONFLICT (content): Merge conflict in b.ts\n'));
    H.git.getConflictFiles.mockResolvedValue(['b.ts']);
    H.git.getOperationState.mockResolvedValue({ type: 'rebase' });
    await dispatch({ type: 'continueOperation' });
    expect(postedOfType('conflictData').at(-1)!.payload!.files).toEqual([{ path: 'b.ts', resolved: false }]);
    expect(postedOfType('operationComplete').filter(m => m.payload!.operation === 'continue')).toHaveLength(0);
  });
});

describe('MainPanel abortOperation', () => {
  it('reports completion after a successful abort', async () => {
    await dispatch({ type: 'abortOperation' });
    expect(H.git.abortOperation).toHaveBeenCalled();
    expect(postedOfType('operationComplete').at(-1)!.payload).toEqual({ operation: 'abort' });
  });

  it('surfaces the error, not just the unchanged conflict, when the abort fails', async () => {
    H.git.abortOperation.mockRejectedValueOnce(new GitError('error: could not abort', 1, ['merge']));
    H.git.getConflictFiles.mockResolvedValue(['a.ts']);
    H.git.getOperationState.mockResolvedValue({ type: 'merge' });
    await dispatch({ type: 'abortOperation' });
    expect(postedOfType('conflictData')).not.toHaveLength(0);
    expect(postedOfType('error').at(-1)!.payload!.source).toBe('abortOperation');
    expect(postedOfType('operationComplete').filter(m => m.payload!.operation === 'abort')).toHaveLength(0);
  });
});
