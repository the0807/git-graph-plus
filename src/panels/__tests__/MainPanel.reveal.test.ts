import { describe, it, expect, vi } from 'vitest';

// Showing commits, modals and conflicts in the panel from outside it, and stale answers (fakes: MainPanel.mocks.ts).
vi.mock('vscode', async () => (await import('./MainPanel.mocks')).vscodeMock());
vi.mock('../../git/git-service', async orig => (await import('./MainPanel.mocks')).gitServiceMock(await orig()));
vi.mock('../../services/file-watcher', async () => (await import('./MainPanel.mocks')).fileWatcherMock());
vi.mock('../../services/repo-discovery', async () => (await import('./MainPanel.mocks')).repoDiscoveryMock());
vi.mock('../../services/vscode-git-bridge', async orig => (await import('./MainPanel.mocks')).gitBridgeMock(await orig()));
vi.mock('../../services/file-icon-theme', async () => (await import('./MainPanel.mocks')).fileIconThemeMock());

import { MainPanel } from '../MainPanel';
import { extUri, postedOfType, dispatch, useMainPanelHarness } from './MainPanel.helpers';
import { H } from './MainPanel.mocks';
import { commit } from '../../git/__tests__/commit-fixture';
import { GitError } from '../../git/git-service';

useMainPanelHarness();

describe('MainPanel with a log that another read replaces', () => {
  /** A getLog under way, and what git answers it with in the end. */
  async function loadUnderWay() {
    await dispatch({ type: 'getLog', payload: { limit: 200 } });
    let finish!: (commits: ReturnType<typeof commit>[]) => void;
    H.git.log.mockReturnValueOnce(new Promise(r => { finish = r; }) as never);
    const load = dispatch({ type: 'getLog', payload: { limit: 400 } });
    await vi.waitFor(() => expect(H.git.log).toHaveBeenCalledTimes(2));
    return async () => { finish([]); await load; };
  }

  it('still brings it after a jump to a commit that does not exist', async () => {
    const finish = await loadUnderWay();
    await dispatch({ type: 'revealCommitInGraph', payload: { hash: 'abc1234' } });
    await finish();
    expect(postedOfType('error')).toHaveLength(1);
    expect(postedOfType('logData').map(m => m.payload!.currentLimit)).toEqual([200, 400]);
  });

  it('ends the loading when the refresh that replaces it fails', async () => {
    const finish = await loadUnderWay();
    H.git.log.mockRejectedValueOnce(new Error('git failed'));
    await MainPanel.currentPanel!.refreshAll();
    await finish();
    expect(postedOfType('error').map(m => m.payload)).toEqual([{ message: 'git failed', source: 'getLog' }]);
  });

  it('says nothing of a failed refresh that nothing waits for', async () => {
    await dispatch({ type: 'getLog', payload: { limit: 200 } });
    H.git.log.mockRejectedValueOnce(new Error('git failed'));
    await MainPanel.currentPanel!.refreshAll();
    expect(postedOfType('error')).toEqual([]);
  });
});

describe('MainPanel revealCommitInGraph (Show in Graph for unloaded commits)', () => {
  it('pins from a stash\'s base commit so the stash row is shown above it', async () => {
    const STASH = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const BASE = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    H.git.searchByHash.mockResolvedValue(commit(STASH) as never);
    H.git.stashList.mockResolvedValue([{ index: 0, message: 'WIP', date: '', hash: STASH, parentHash: BASE }] as never);
    H.git.logPinnedCommit.mockResolvedValue([commit(STASH), commit(BASE)]);

    await dispatch({ type: 'revealCommitInGraph', payload: { hash: STASH } });

    expect(H.git.logPinnedCommit).toHaveBeenCalledWith(BASE, expect.any(Number), expect.any(Object));
    expect(postedOfType('logData').at(-1)!.payload!.slice).toEqual({ hash: STASH });
  });

  it('loads the graph down to a commit it lists, and keeps that window', async () => {
    await dispatch({ type: 'getLog', payload: { limit: 200, branches: ['main'] } });
    H.git.existingRefs.mockResolvedValue(['main']);
    H.git.searchByHash.mockResolvedValue(commit('fullhash1') as never);
    H.git.logPosition.mockResolvedValue(700);
    H.git.log.mockResolvedValue([commit('newest1'), commit('fullhash1')]);

    await dispatch({ type: 'revealCommitInGraph', payload: { hash: 'fullhash1', scrollOnly: true } });

    expect(H.git.logPosition).toHaveBeenCalledWith('fullhash1', expect.objectContaining({ branches: ['main'] }));
    expect(H.git.logPinnedCommit).not.toHaveBeenCalled();
    const { payload } = postedOfType('logData').at(-1)!;
    expect(payload!.slice).toBeUndefined();
    expect(payload!.reveal).toEqual({ hash: 'fullhash1', scrollOnly: true });
    expect(payload!.currentLimit).toBe(751);
  });

  it('drops the filters that leave HEAD out for a jump to it, and only those', async () => {
    H.git.existingRefs.mockResolvedValue(['old']);
    H.git.searchByHash.mockResolvedValue(commit('headhash') as never);
    H.git.log.mockResolvedValue([commit('headhash')]);
    H.git.logPosition.mockImplementation(((_hash: string, options: { branches?: string[] }) => Promise.resolve(options.branches ? null : 3)) as never);
    const jump = () => dispatch({ type: 'revealCommitInGraph', payload: { hash: 'headhash', scrollOnly: true, clearFilters: true } });
    await dispatch({ type: 'getLog', payload: { limit: 200, branches: ['old'] } });

    await jump();

    expect(H.git.logPinnedCommit).not.toHaveBeenCalled();
    expect(H.git.log).toHaveBeenLastCalledWith(expect.objectContaining({ branches: undefined }));
    expect(postedOfType('logData').at(-1)!.payload).toMatchObject({ branches: [], remoteFilter: [], reveal: { hash: 'headhash', scrollOnly: true } });
    // Nor does the panel remember them.
    await jump();
    expect(H.git.logPosition.mock.calls.at(-1)![1]).toMatchObject({ branches: undefined });

    // Filters that list HEAD stay.
    H.git.logPosition.mockResolvedValue(700);
    await dispatch({ type: 'getLog', payload: { limit: 200, branches: ['old'] } });
    await jump();
    expect(postedOfType('logData').at(-1)!.payload!.branches).toEqual(['old']);
  });

  it('fetches a pinned slice and posts logData with that slice and those commits', async () => {
    H.git.searchByHash.mockResolvedValue(commit('fullhash1') as never);
    H.git.logPinnedCommit.mockResolvedValue([commit('fullhash1'), commit('parent111')]);

    await dispatch({ type: 'revealCommitInGraph', payload: { hash: 'fullhash1' } });

    expect(H.git.searchByHash).toHaveBeenCalledWith('fullhash1');
    expect(H.git.logPinnedCommit).toHaveBeenCalledWith('fullhash1', expect.any(Number), {
      sortOrder: expect.any(String),
    });
    // The pinned view replaces the graph: no regular log fetch.
    expect(H.git.log).not.toHaveBeenCalled();
    const data = postedOfType('logData').at(-1)!;
    expect(data.payload!.slice).toEqual({ hash: 'fullhash1' });
    expect((data.payload!.commits as Array<{ hash: string }>).map(c => c.hash))
      .toEqual(['fullhash1', 'parent111']);
    expect(data.payload!.hasMore).toBe(false);
  });

  it('resolves short reflog hashes to the full hash via searchByHash', async () => {
    H.git.searchByHash.mockResolvedValue(commit('abcdef1234567890abcdef1234567890abcdef12') as never);
    H.git.logPinnedCommit.mockResolvedValue([commit('abcdef1234567890abcdef1234567890abcdef12')]);

    await dispatch({ type: 'revealCommitInGraph', payload: { hash: 'abcdef1' } });

    expect(H.git.logPinnedCommit).toHaveBeenCalledWith(
      'abcdef1234567890abcdef1234567890abcdef12',
      expect.any(Number),
      expect.objectContaining({ sortOrder: expect.any(String) }),
    );
    const data = postedOfType('logData').at(-1)!;
    expect(data.payload!.slice).toEqual({ hash: 'abcdef1234567890abcdef1234567890abcdef12' });
  });

  it('posts an error instead of logData when the hash is unknown', async () => {
    H.git.searchByHash.mockResolvedValue(null);

    await dispatch({ type: 'revealCommitInGraph', payload: { hash: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef' } });

    expect(postedOfType('logData').length).toBe(0);
    expect(postedOfType('error').length).toBeGreaterThan(0);
  });

  it('keeps the normal graph\'s loaded window as currentLimit so Clear restores it', async () => {
    await dispatch({ type: 'getLog', payload: { limit: 350 } });
    H.git.searchByHash.mockResolvedValue(commit('fullhash1') as never);
    H.git.logPinnedCommit.mockResolvedValue([commit('fullhash1')]);

    await dispatch({ type: 'revealCommitInGraph', payload: { hash: 'fullhash1' } });

    expect(postedOfType('logData').at(-1)!.payload!.currentLimit).toBe(350);
  });

  it('a normal getLog posts no slice so the webview clears the pin', async () => {
    H.git.log.mockResolvedValue([commit('aaaaaaa1')]);

    await dispatch({ type: 'getLog', payload: {} });

    const data = postedOfType('logData').at(-1)!;
    expect('slice' in data.payload!).toBe(false);
  });
});

describe('MainPanel.revealInGraph (sidebar stash click)', () => {
  it('posts revealCommit with the Changes tab to an open panel on the same repo', async () => {
    await dispatch({ type: 'getBranches' }); // the webview has mounted
    MainPanel.revealInGraph(extUri, '/repo', 'abc123');
    expect(postedOfType('revealCommit').at(-1)).toEqual({
      type: 'revealCommit', payload: { hash: 'abc123', detailsTab: 'changes' },
    });
  });

  it('queues the reveal for a new panel until the webview has asked for branches', async () => {
    (MainPanel.currentPanel as unknown as { dispose?: () => void } | undefined)?.dispose?.();
    (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;

    MainPanel.revealInGraph(extUri, '/repo', 'abc123');
    expect(postedOfType('revealCommit')).toHaveLength(0);

    await dispatch({ type: 'getBranches' });
    expect(postedOfType('revealCommit').at(-1)!.payload).toEqual({ hash: 'abc123', detailsTab: 'changes' });
  });
});

describe('MainPanel stale answers and leftovers', () => {
  it("drops the old repo's link rules when a repo switch lands while they are read", async () => {
    H.repos = [{ path: '/repo', name: 'repo', type: 'root' }, { path: '/other', name: 'other', type: 'root' }];
    let answerOld!: (remotes: unknown[]) => void;
    H.git.remotes.mockImplementationOnce(() => new Promise(r => { answerOld = r; }));
    await dispatch({ type: 'webviewReady' });
    await vi.waitFor(() => expect(answerOld).toBeDefined());

    await MainPanel.currentPanel!.switchRepo('/other');
    await vi.waitFor(() => expect(postedOfType('setCommitLinkRules').length).toBeGreaterThan(0));
    answerOld([{ name: 'origin', fetchUrl: 'git@github.com:old/repo.git' }]);
    await new Promise(r => setTimeout(r, 0));

    expect(postedOfType('setCommitLinkRules').at(-1)!.payload).toEqual({ rules: [] });
  });

  it('forgets a reveal queued for a panel closed before its webview mounted', async () => {
    (MainPanel.currentPanel as unknown as { dispose?: () => void } | undefined)?.dispose?.();
    (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;
    MainPanel.revealInGraph(extUri, '/repo', 'abc123');
    (MainPanel.currentPanel as unknown as { dispose: () => void }).dispose();
    (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;

    MainPanel.createOrShow(extUri, '/repo');
    await dispatch({ type: 'getBranches' });
    expect(postedOfType('revealCommit')).toHaveLength(0);
  });

  it("reports the operation's own error when the conflict check after it fails too", async () => {
    H.git.merge.mockRejectedValueOnce(new GitError('fatal: refusing to merge unrelated histories\n', 128, ['merge']));
    H.git.getConflictFiles.mockRejectedValueOnce(new GitError('timed out', null, ['diff']));
    await dispatch({ type: 'merge', payload: { branch: 'x' } });
    expect(postedOfType('error').at(-1)!.payload).toMatchObject({ source: 'merge' });
  });
});

describe('MainPanel.showModalWithPanel (sidebar commands)', () => {
  const closePanel = () => {
    (MainPanel.currentPanel as unknown as { dispose?: () => void } | undefined)?.dispose?.();
    (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;
  };

  it("opens a closed panel on the sidebar's repo, not the active editor's folder, and shows the modal there", async () => {
    closePanel();
    H.repos = [{ path: '/ws/a', name: 'a', type: 'root' }, { path: '/ws/b', name: 'b', type: 'root' }];
    MainPanel.showModalWithPanel(extUri, '/ws/b', { modal: 'createBranch' });
    expect(MainPanel.currentPanel!.repoPath).toBe('/ws/b');

    await dispatch({ type: 'getBranches' });
    expect(postedOfType('showModal').at(-1)!.payload).toEqual({ modal: 'createBranch' });
  });

  it('holds a modal for a panel whose webview has not mounted yet, since the post would be dropped', async () => {
    MainPanel.showModalWithPanel(extUri, '/repo', { modal: 'createTag' });
    expect(postedOfType('showModal')).toHaveLength(0);

    await dispatch({ type: 'getBranches' });
    expect(postedOfType('showModal').at(-1)!.payload).toEqual({ modal: 'createTag' });
  });

  it('moves an open panel to the sidebar repo before showing the modal', async () => {
    H.repos = [{ path: '/repo', name: 'repo', type: 'root' }, { path: '/other', name: 'other', type: 'root' }];
    await dispatch({ type: 'getBranches' }); // the webview has mounted
    MainPanel.showModalWithPanel(extUri, '/other', { modal: 'stashSave' });
    await vi.waitFor(() => expect(postedOfType('showModal')).toHaveLength(1));
    expect(MainPanel.currentPanel!.repoPath).toBe('/other');
  });

  it('drops the modal when the panel moved on to another repo meanwhile', async () => {
    await dispatch({ type: 'getBranches' });
    let finish!: (log: never[]) => void;
    H.git.log.mockImplementationOnce(() => new Promise(r => { finish = r as (log: never[]) => void; }));
    MainPanel.showModalWithPanel(extUri, '/other', { modal: 'stashSave' });
    await vi.waitFor(() => expect(finish).toBeDefined());
    const next = MainPanel.currentPanel!.switchRepo('/third');
    finish([]);
    await next;
    // The first switch settles in the same turns as the second.
    await new Promise(r => setTimeout(r));
    expect(MainPanel.currentPanel!.repoPath).toBe('/third');
    expect(postedOfType('showModal')).toHaveLength(0);
  });
});

describe('MainPanel.openPanel (a tab of its own)', () => {
  it('leaves the shared panel and what it saves alone', async () => {
    const shared = MainPanel.currentPanel!;
    const fake = H.panel!;
    const toShared = H.messageHandler!;
    const own = MainPanel.openPanel({ ...fake, onDidDispose: vi.fn(), dispose: vi.fn() } as unknown as import('vscode').WebviewPanel, extUri, '/other');
    expect(MainPanel.currentPanel).toBe(shared);
    expect(own.repoPath).toBe('/other');

    own.graph.branchFilter = ['theirs'];
    MainPanel.showModalWithPanel(extUri, '/repo', { modal: 'deleteBranch', branchName: 'x' } as never);
    (own as unknown as { dispose(): void }).dispose();
    expect(MainPanel.currentPanel).toBe(shared);
    expect((MainPanel as unknown as { savedGraph: { branchFilter?: string[] } }).savedGraph.branchFilter).toBeUndefined();
    await toShared({ type: 'getBranches' });
    expect(postedOfType('showModal').at(-1)!.payload).toMatchObject({ branchName: 'x' });
  });
});
