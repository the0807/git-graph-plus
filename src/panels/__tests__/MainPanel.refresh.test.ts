import { describe, it, expect, vi, beforeEach } from 'vitest';

// MainPanel's refreshes: orchestration, inputs, graph view state (fakes: MainPanel.mocks.ts).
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

useMainPanelHarness();

/** Remotes, each on a repository of its own name. */
const on = (...names: string[]) => names.map(name => ({ name, fetchUrl: `git@github.com:o/${name}.git` }));
/** The repository the last commit link rules go to. */
const linkedTo = () => /github\.com\/o\/([^/]+)\//.exec(JSON.stringify(postedOfType('setCommitLinkRules').at(-1)?.payload))?.[1];

describe('MainPanel orchestration logic', () => {
  it('fastForward (checkout path) stashes, checks out, ff-merges, then pops', async () => {
    H.git.stashTop.mockResolvedValueOnce(null).mockResolvedValueOnce('s1');
    await dispatch({ type: 'fastForward', payload: { local: 'main', remote: 'origin/main', localChanges: 'stash' } });
    expect(H.git.stashSave).toHaveBeenCalled();
    expect(H.git.checkout).toHaveBeenCalledWith('main', {});
    expect(H.git.merge).toHaveBeenCalledWith('refs/remotes/origin/main', { ffOnly: true });
    expect(H.git.stashPop).toHaveBeenCalledWith('s1');
    expect(postedOfType('operationComplete').length).toBeGreaterThan(0);
  });

  it('fastForward surfaces an error when the post-merge stash pop fails', async () => {
    H.git.stashTop.mockResolvedValueOnce(null).mockResolvedValueOnce('s1');
    H.git.stashPop.mockRejectedValueOnce(new Error('pop conflict'));
    await dispatch({ type: 'fastForward', payload: { local: 'main', remote: 'origin/main', localChanges: 'stash' } });
    const err = postedOfType('error').at(-1)!;
    expect(err.payload!.message).toBe('stashPopAfterFastForwardFailed');
  });

  it('stashSave reports "no changes" when no new stash appears', async () => {
    H.git.stashTop.mockResolvedValueOnce('s0').mockResolvedValueOnce('s0'); // before == after
    await dispatch({ type: 'stashSave', payload: {} });
    expect(postedOfType('error').at(-1)!.payload!.message).toBe('noChangesToStash');
  });

  it('stashSave confirms success when a new stash entry appears', async () => {
    H.git.stashTop.mockResolvedValueOnce(null).mockResolvedValueOnce('s1');
    await dispatch({ type: 'stashSave', payload: { message: 'wip', keepIndex: true } });
    expect(H.git.stashSave).toHaveBeenCalledWith('wip', undefined, true);
    expect(postedOfType('operationComplete').some(m => m.payload!.operation === 'stashSave')).toBe(true);
  });

  it('drops a stale file-diff response so a slower earlier request cannot clobber a newer one', async () => {
    let resolveFirst!: (v: unknown) => void;
    H.git.showCommitDiff
      .mockImplementationOnce(() => new Promise(r => { resolveFirst = r as (v: unknown) => void; }))
      .mockResolvedValueOnce([{ file: 'b.ts', hunks: [] }] as never);

    const p1 = dispatch({ type: 'getFileDiff', payload: { hash: 'h', file: 'a.ts' } });
    const p2 = dispatch({ type: 'getFileDiff', payload: { hash: 'h', file: 'b.ts' } });
    await p2; // newest request resolves and is delivered
    resolveFirst([{ file: 'a.ts', hunks: [] }]); // older request resolves late
    await p1;

    const diffs = postedOfType('fileDiffData');
    expect(diffs).toHaveLength(1);
    expect(diffs[0].payload!.file).toBe('b.ts');
  });

  it('discards a stale getLog from the previous repo after switching repos', async () => {
    // Two repos so the switchRepo allow-list check passes.
    H.repos = [
      { path: '/repo', name: 'repo', type: 'root' },
      { path: '/repo-b', name: 'repo-b', type: 'nested' },
    ];
    await dispatch({ type: 'getRepoList' }); // populate cachedRepos

    // First getLog (against the old repo) is held in-flight; later log() calls
    // (the switch's refreshAll + the new repo's getLog) return the new commits.
    let resolveOld!: (v: unknown) => void;
    H.git.log
      .mockImplementationOnce(() => new Promise(r => { resolveOld = r as (v: unknown) => void; }))
      .mockResolvedValue([commit('bbbbbbb2')]);

    const pOld = dispatch({ type: 'getLog', payload: {} }); // old repo, in-flight

    // Switching must not reset the sequence counter, or the next getLog reuses
    // the same seq number and the stale in-flight response sneaks past the guard.
    await dispatch({ type: 'switchRepo', payload: { path: '/repo-b' } });
    await dispatch({ type: 'getLog', payload: {} }); // new repo

    // The old repo's log resolves late with its (foreign) commits.
    resolveOld([commit('aaaaaaa1')]);
    await pOld;

    const logs = postedOfType('logData');
    const lastCommits = logs.at(-1)!.payload!.commits as Array<{ hash: string }>;
    expect(lastCommits.map(c => c.hash)).toEqual(['bbbbbbb2']);
    // The foreign commit from the old repo must never reach the webview.
    expect(logs.some(l => (l.payload!.commits as Array<{ hash: string }>).some(c => c.hash === 'aaaaaaa1'))).toBe(false);
  });

  it('discards stale reflog and stats responses from the previous repo after switching repos', async () => {
    H.repos = [
      { path: '/repo', name: 'repo', type: 'root' },
      { path: '/repo-b', name: 'repo-b', type: 'nested' },
    ];
    await dispatch({ type: 'getRepoList' });

    let resolveOldReflog!: (v: unknown) => void;
    let resolveOldStats!: (v: unknown) => void;

    H.git.getReflog
      .mockImplementationOnce(() => new Promise(r => { resolveOldReflog = r as (v: unknown) => void; }))
      .mockResolvedValue({ entries: [{ hash: 'bbbbbbb2', shortHash: 'bbbbbbb', selector: 'HEAD@{0}', message: 'commit: new', date: '', dangling: false }], hasMore: false });
    H.git.stats
      .mockImplementationOnce(() => new Promise(r => { resolveOldStats = r as (v: unknown) => void; }))
      .mockResolvedValue({ byAuthor: [{ author: 'New', email: 'new@example.com', count: 1 }], byWeekdayHour: [{ weekday: 1, hour: 9, count: 1 }] });

    const pOldReflog = dispatch({ type: 'getReflog', payload: { requestId: 'r1' } });
    const pOldStats = dispatch({ type: 'getStats', payload: { requestId: 's1', period: 'all' } });

    await dispatch({ type: 'switchRepo', payload: { path: '/repo-b' } });
    await dispatch({ type: 'getReflog', payload: { requestId: 'r2' } });
    await dispatch({ type: 'getStats', payload: { requestId: 's2', period: 'all' } });

    resolveOldReflog({ entries: [{ hash: 'aaaaaaa1', shortHash: 'aaaaaaa', selector: 'HEAD@{0}', message: 'commit: old', date: '', dangling: false }], hasMore: false });
    resolveOldStats({ byAuthor: [{ author: 'Old', email: 'old@example.com', count: 1 }], byWeekdayHour: [{ weekday: 0, hour: 0, count: 1 }] });
    await Promise.all([pOldReflog, pOldStats]);

    const reflogs = postedOfType('reflogData');
    expect(reflogs.some(m => (m.payload!.entries as Array<{ hash: string }>).some(e => e.hash === 'aaaaaaa1'))).toBe(false);
    expect((reflogs.at(-1)!.payload!.entries as Array<{ hash: string }>)[0].hash).toBe('bbbbbbb2');

    const stats = postedOfType('statsData');
    expect(stats.some(m => (m.payload!.stats as { byAuthor: Array<{ author: string }> }).byAuthor.some(a => a.author === 'Old'))).toBe(false);
    expect((stats.at(-1)!.payload!.stats as { byAuthor: Array<{ author: string }> }).byAuthor[0].author).toBe('New');
  });

  it('a refresh that lands after a newer Load more does not shrink the graph back', async () => {
    await dispatch({ type: 'getLog', payload: { limit: 1 } });
    // The refresh starts first, with the 1-commit window, and is held in flight.
    let resolveRefresh!: (v: unknown) => void;
    H.git.log
      .mockImplementationOnce(() => new Promise(r => { resolveRefresh = r as (v: unknown) => void; }))
      .mockResolvedValueOnce([commit('aaaaaaa1'), commit('bbbbbbb2'), commit('ccccccc3')]);
    const panel = MainPanel.currentPanel as unknown as { refreshAll(): Promise<void> };
    const pRefresh = panel.refreshAll();
    await dispatch({ type: 'getLog', payload: { limit: 2 } }); // Load more
    resolveRefresh([commit('aaaaaaa1'), commit('bbbbbbb2')]);
    await pRefresh;

    const lastLog = postedOfType('logData').at(-1)!.payload as { commits: Array<{ hash: string }>; currentLimit: number };
    expect(lastLog.commits.map(c => c.hash)).toEqual(['aaaaaaa1', 'bbbbbbb2']);
    expect(lastLog.currentLimit).toBe(2);
    expect(postedOfType('fullRefresh')).toHaveLength(0);
    // The superseded refresh still delivers its (fresh) ref data.
    expect(postedOfType('branchData').length).toBeGreaterThan(0);
  });

  it('a refresh asked to scroll to HEAD while another runs passes the request on to the queued one', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    let resolveFirst!: (v: unknown) => void;
    H.git.log
      .mockImplementationOnce(() => new Promise(r => { resolveFirst = r as (v: unknown) => void; }))
      .mockResolvedValue([commit('aaaaaaa1')]);
    const panel = MainPanel.currentPanel as unknown as { refreshAll(scope?: string, options?: { showHead?: string }): Promise<void> };
    const first = panel.refreshAll();
    let queuedSettled = false;
    const queuedCall = panel.refreshAll('full', { showHead: 'scroll' }).then(() => { queuedSettled = true; }); // queued behind the first
    await Promise.resolve();
    expect(queuedSettled).toBe(false);
    resolveFirst([commit('aaaaaaa1')]);
    await first;
    // The queued caller settles once its own pass has posted, so a reveal
    // after a repo switch lands on the new graph.
    await queuedCall;
    expect(postedOfType('fullRefresh')).toHaveLength(2);
    const [ran, queued] = postedOfType('fullRefresh').map(m => (m.payload as { showHead?: string }).showHead);
    expect(ran).toBeUndefined();
    expect(queued).toBe('scroll');
  });

  it('refreshAll applies the saved filter before the first getLog so it does not flash the full unfiltered graph', async () => {
    Object.assign(MainPanel as unknown as Record<string, unknown>, {
      savedGraph: { remoteFilter: ['origin'], branchFilter: ['main'], simplify: false, collapsedMerges: [] },
    });
    H.git.log.mockResolvedValue([commit('aaaaaaa1')]);

    // An early refresh (file watcher / repo auto-switch / config change) can
    // fire before the webview's first getLog establishes the session filter.
    await (MainPanel.currentPanel as unknown as { refreshAll(): Promise<void> }).refreshAll();

    const logArgs = H.git.log.mock.calls.at(-1)![0] as { remoteFilter?: unknown; branches?: unknown };
    expect(logArgs.remoteFilter).toEqual(['origin']);
    expect(logArgs.branches).toEqual(['main']);

    // The graph payload must carry the same filter the webview will keep.
    const refresh = postedOfType('fullRefresh').at(-1)!;
    const logData = (refresh.payload as { logData: { remoteFilter?: unknown; branches?: unknown } }).logData;
    expect(logData.remoteFilter).toEqual(['origin']);
    expect(logData.branches).toEqual(['main']);
  });

  it('the first getLog applies the saved filter only where it names none, and later ones never', async () => {
    Object.assign(MainPanel as unknown as Record<string, unknown>, {
      savedGraph: { remoteFilter: ['origin'], branchFilter: ['main'], simplify: false, collapsedMerges: [] },
    });
    H.git.log.mockResolvedValue([commit('aaaaaaa1')]);
    const lastLogArgs = () => H.git.log.mock.calls.at(-1)![0] as { remoteFilter?: unknown; branches?: unknown };

    await dispatch({ type: 'getLog', payload: { remoteFilter: ['fork'] } });
    expect(lastLogArgs()).toMatchObject({ remoteFilter: ['fork'], branches: ['main'] });

    await dispatch({ type: 'getLog', payload: {} });
    expect(lastLogArgs().remoteFilter).toBeUndefined();
    expect(lastLogArgs().branches).toBeUndefined();
  });
});

describe('MainPanel refresh inputs', () => {
  const panel = () => MainPanel.currentPanel as unknown as { refreshAll(): Promise<void>; graph: { branchFilter?: string[] } };
  const settle = () => new Promise(r => setTimeout(r, 0));

  it('a refresh before the first getLog loads initialCommitCount commits', async () => {
    await panel().refreshAll();
    expect((H.git.log.mock.calls.at(-1)![0] as { limit: number }).limit).toBe(201);
  });

  // `git log <deleted branch>` fails, which used to leave the graph stuck.
  it('drops filtered branches that no longer exist, and the filter once none is left', async () => {
    await dispatch({ type: 'getLog', payload: { branches: ['main', 'gone'] } });
    expect((H.git.log.mock.calls.at(-1)![0] as { branches?: string[] }).branches).toEqual(['main', 'gone']);

    H.git.existingRefs.mockResolvedValueOnce(['main']);
    await panel().refreshAll();
    expect((H.git.log.mock.calls.at(-1)![0] as { branches?: string[] }).branches).toEqual(['main']);
    expect((postedOfType('fullRefresh').at(-1)!.payload as { logData: { branches?: string[] } }).logData.branches).toEqual(['main']);
    expect(panel().graph.branchFilter).toEqual(['main']);

    H.git.existingRefs.mockResolvedValueOnce([]);
    await panel().refreshAll();
    expect((H.git.log.mock.calls.at(-1)![0] as { branches?: string[] }).branches).toBeUndefined();
    expect((postedOfType('fullRefresh').at(-1)!.payload as { logData: { branches?: string[] } }).logData.branches).toEqual([]);
    expect(panel().graph.branchFilter).toBeUndefined();
  });

  it('settings that need a reload refresh once when they change together', async () => {
    await settle();
    H.git.log.mockClear();
    H.configListener!({ affectsConfiguration: key => ['gitGraphPlus.graphSortOrder', 'gitGraphPlus.showReflogCommits', 'gitGraphPlus.branchColors'].includes(key) });
    await settle();
    expect(H.git.log).toHaveBeenCalledTimes(1);
  });

  it('absorbs the watcher events of its own operations, but not of a change the watcher reported', async () => {
    await settle();
    H.watcherSuppress.mockClear();
    await dispatch({ type: 'merge', payload: { branch: 'x' } });
    expect(H.watcherSuppress).toHaveBeenCalledTimes(1);
    H.watcherSuppress.mockClear();
    H.git.log.mockClear();
    // An external fetch may still be writing refs: nothing may be dropped.
    H.watcherOnChange!('refs');
    await vi.waitFor(() => expect(H.git.log).toHaveBeenCalled());
    expect(H.watcherSuppress).not.toHaveBeenCalled();
  });

  it("absorbs an operation's watcher events even when its refresh joins the one queued behind a running refresh", async () => {
    await settle();
    let finishFirst!: (v: unknown) => void;
    H.git.log.mockImplementationOnce(() => new Promise(r => { finishFirst = r; }));
    const panel = MainPanel.currentPanel as unknown as { refreshAll(): Promise<void> };
    const first = panel.refreshAll();
    await vi.waitFor(() => expect(finishFirst).toBeDefined());
    H.watcherSuppress.mockClear();

    const queued = panel.refreshAll(); // the refresh after an operation, queued
    expect(H.watcherSuppress).toHaveBeenCalledTimes(1);
    finishFirst([]);
    await first;
    await queued;
  });

  it('re-reads commit link rules after a ref change only when the git config changed', async () => {
    // The pipelines and pull requests look at the remotes' URLs too, once there are commits.
    H.config = { showPipelineStatus: false, showPullRequests: false };
    try {
      // Let the panel's own first read (once the webview is ready) land before counting.
      await dispatch({ type: 'webviewReady' });
      await vi.waitFor(() => expect(postedOfType('setCommitLinkRules')).toHaveLength(1));
      H.git.log.mockClear();
      H.watcherOnChange!('refs');
      // The refresh runs first; then the config mtime (a real fs.stat) is compared.
      await vi.waitFor(() => expect(H.git.log).toHaveBeenCalled());
      await new Promise(r => setTimeout(r, 50));
      expect(postedOfType('setCommitLinkRules')).toHaveLength(1);
    } finally {
      H.config = {};
    }
  });

  it('reads the commit link rules from the remote repoLinkRemote names, where there is one', async () => {
    H.config = { repoLinkRemote: 'upstream' };
    try {
      H.git.remotes.mockResolvedValue(on('origin', 'upstream'));
      await dispatch({ type: 'webviewReady' });
      await vi.waitFor(() => expect(linkedTo()).toBe('upstream'));
      H.git.remotes.mockResolvedValue(on('origin'));
      H.configListener!({ affectsConfiguration: key => key === 'gitGraphPlus.repoLinkRemote' });
      await vi.waitFor(() => expect(linkedTo()).toBe('origin'));
    } finally {
      H.config = {};
    }
  });

  it('reads the commit link rules from the remote checkout.defaultRemote names', async () => {
    H.git.remotes.mockResolvedValue(on('company', 'origin'));
    H.git.preferredRemote.mockResolvedValue('company');
    await dispatch({ type: 'webviewReady' });
    await vi.waitFor(() => expect(linkedTo()).toBe('company'));
  });

  it('reads the commit link rules from the only remote when it is not called origin', async () => {
    H.git.remotes.mockResolvedValue(on('company'));
    await dispatch({ type: 'webviewReady' });
    await vi.waitFor(() => expect(linkedTo()).toBe('company'));
  });

  it('reads the new repo\'s commit link rules on a repo switch', async () => {
    await dispatch({ type: 'webviewReady' });
    H.repos = [{ path: '/repo', name: 'repo', type: 'root' }, { path: '/other', name: 'other', type: 'root' }];
    await dispatch({ type: 'getRepoList', payload: { rescan: true } });
    await vi.waitFor(() => expect(postedOfType('setCommitLinkRules')).toHaveLength(1));
    H.git.remotes.mockResolvedValue(on('origin'));
    await dispatch({ type: 'switchRepo', payload: { path: '/other' } });
    // Behind a real fs.stat of the git config.
    await vi.waitFor(() => expect(linkedTo()).toBe('origin'));
  });
});

describe('MainPanel graph simplify and collapsible merges (#95)', () => {
  const cp = (hash: string, parents: string[] = [], refs: Array<{ type: string; name: string }> = []) =>
    ({ ...commit(hash), parents, refs });
  // main: M merges feature (f2 <- f1) that forked at m1; a linear tail below.
  const graph = () => [
    cp('top', ['M'], [{ type: 'branch', name: 'main' }]),
    cp('M', ['m1', 'f2']),
    cp('f2', ['f1']),
    cp('f1', ['m1']),
    cp('m1', ['m0']),
    cp('m0'),
  ];
  const lastLog = () => postedOfType('logData').at(-1)!.payload!;
  const hashesOf = (p: Record<string, unknown>) => (p.commits as Array<{ hash: string }>).map(c => c.hash);

  beforeEach(() => {
    H.git.log.mockResolvedValue(graph() as never);
  });

  it('setSimplifyGraph re-posts logData without calling git log', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    H.git.log.mockClear();
    await dispatch({ type: 'setSimplifyGraph', payload: { enabled: true } });
    expect(H.git.log).not.toHaveBeenCalled();
    expect(lastLog().simplifyGraph).toBe(true);
    // f2 is the expanded merge's branch tip and stays (ea85ab9); the linear f1
    // below it is hidden, and m1 stays as the feature branch fork point.
    expect(hashesOf(lastLog())).toEqual(['top', 'M', 'f2', 'm1', 'm0']);
    expect(lastLog().simplifiedCount).toEqual({ f2: 1 });
  });

  it('setMergeCollapsed hides the branch and reports collapsedCount', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    await dispatch({ type: 'setMergeCollapsed', payload: { hash: 'M', collapsed: true } });
    expect(hashesOf(lastLog())).toEqual(['top', 'M', 'm1', 'm0']);
    expect(lastLog().collapsedCount).toEqual({ M: 2 });
    expect(new Set(lastLog().hiddenHashes as string[])).toEqual(new Set(['f1', 'f2']));
    await dispatch({ type: 'setMergeCollapsed', payload: { hash: 'M', collapsed: false } });
    expect(hashesOf(lastLog())).toHaveLength(6);
  });

  it('posts real parents and sends rewired ones separately as graphParents', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    expect(lastLog().graphParents).toBeUndefined();
    await dispatch({ type: 'setMergeCollapsed', payload: { hash: 'M', collapsed: true } });
    const commits = lastLog().commits as Array<{ hash: string; parents: string[] }>;
    expect(commits.find(c => c.hash === 'M')!.parents).toEqual(['m1', 'f2']);
    expect(lastLog().graphParents).toEqual({ M: ['m1'] });
    await dispatch({ type: 'setMergeCollapsed', payload: { hash: 'M', collapsed: false } });
    await dispatch({ type: 'setSimplifyGraph', payload: { enabled: true } });
    // f2 stays (the branch tip); only f1 is hidden, so f2's parent resolves to m1.
    expect(lastLog().graphParents).toEqual({ f2: ['m1'] });
    expect((lastLog().commits as Array<{ hash: string; parents: string[] }>).find(c => c.hash === 'M')!.parents).toEqual(['m1', 'f2']);
  });

  it('setAllMergesCollapsed collapses every expandable merge, then expands all', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    await dispatch({ type: 'setAllMergesCollapsed', payload: { collapsed: true } });
    expect(hashesOf(lastLog())).toEqual(['top', 'M', 'm1', 'm0']);
    await dispatch({ type: 'setAllMergesCollapsed', payload: { collapsed: false } });
    expect(hashesOf(lastLog())).toHaveLength(6);
  });

  it('refresh keeps the collapsed state', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    await dispatch({ type: 'setMergeCollapsed', payload: { hash: 'M', collapsed: true } });
    await (MainPanel.currentPanel as unknown as { refreshAll(): Promise<void> }).refreshAll();
    const refresh = postedOfType('fullRefresh').at(-1)!.payload! as { logData: Record<string, unknown> };
    expect(hashesOf(refresh.logData)).toEqual(['top', 'M', 'm1', 'm0']);
  });

  it('getLog finishing after a toggle renders with the new state', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    let resolveLog!: (v: unknown) => void;
    H.git.log.mockImplementationOnce(() => new Promise(r => { resolveLog = r as (v: unknown) => void; }));
    const pending = dispatch({ type: 'getLog', payload: { limit: 500 } }); // e.g. Load more, in flight
    await dispatch({ type: 'setSimplifyGraph', payload: { enabled: true } });
    resolveLog([cp('new', ['top'], [{ type: 'branch', name: 'x' }]), ...graph()]);
    await pending;
    expect(lastLog().simplifyGraph).toBe(true);
    expect(hashesOf(lastLog())).toEqual(['new', 'top', 'M', 'f2', 'm1', 'm0']);
  });

  it('a toggle during Load more posts a view-only payload with the loaded window size', async () => {
    await dispatch({ type: 'getLog', payload: { limit: 200 } });
    expect(lastLog().viewOnly).toBeUndefined();
    let resolveLog!: (v: unknown) => void;
    H.git.log.mockImplementationOnce(() => new Promise(r => { resolveLog = r as (v: unknown) => void; }));
    const pending = dispatch({ type: 'getLog', payload: { limit: 250 } });
    await dispatch({ type: 'setSimplifyGraph', payload: { enabled: true } });
    expect(lastLog().viewOnly).toBe(true);
    expect(lastLog().currentLimit).toBe(200);
    resolveLog(graph());
    await pending;
    expect(lastLog().viewOnly).toBeUndefined();
    expect(lastLog().currentLimit).toBe(250);
  });

  it('switching repo clears collapsed merges', async () => {
    H.repos = [
      { path: '/repo', name: 'repo', type: 'root' },
      { path: '/repo-b', name: 'repo-b', type: 'nested' },
    ];
    await dispatch({ type: 'getRepoList' });
    await dispatch({ type: 'getLog', payload: {} });
    await dispatch({ type: 'setMergeCollapsed', payload: { hash: 'M', collapsed: true } });
    await dispatch({ type: 'switchRepo', payload: { path: '/repo-b' } });
    await dispatch({ type: 'getLog', payload: {} });
    expect(hashesOf(lastLog())).toHaveLength(6);
    expect(lastLog().collapsedCount).toBeUndefined();
  });

  it('revealHidden expands the merge hiding the hash and turns simplify off when needed', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    await dispatch({ type: 'setSimplifyGraph', payload: { enabled: true } });
    await dispatch({ type: 'setMergeCollapsed', payload: { hash: 'M', collapsed: true } });
    expect(hashesOf(lastLog())).toEqual(['top', 'M', 'm0']);
    await dispatch({ type: 'revealHidden', payload: { hash: 'f1' } });
    expect(hashesOf(lastLog())).toContain('f1');
    expect(lastLog().simplifyGraph).toBe(false);
    expect(lastLog().collapsedCount).toBeUndefined();
  });

  it('revealHidden keeps simplify on when only a fold hid the hash', async () => {
    H.git.log.mockResolvedValue([
      cp('M', ['m1', 'f1'], [{ type: 'branch', name: 'main' }]),
      cp('f1', ['m1'], [{ type: 'tag', name: 'v1' }]),
      cp('m1'),
    ] as never);
    await dispatch({ type: 'getLog', payload: {} });
    await dispatch({ type: 'setSimplifyGraph', payload: { enabled: true } });
    await dispatch({ type: 'setMergeCollapsed', payload: { hash: 'M', collapsed: true } });
    await dispatch({ type: 'revealHidden', payload: { hash: 'f1' } });
    expect(hashesOf(lastLog())).toContain('f1');
    expect(lastLog().simplifyGraph).toBe(true);
  });

  it('simplify and collapse survive panel reopen', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    await dispatch({ type: 'setSimplifyGraph', payload: { enabled: true } });
    await dispatch({ type: 'setMergeCollapsed', payload: { hash: 'M', collapsed: true } });
    (MainPanel.currentPanel as unknown as { dispose(): void }).dispose();
    (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;
    MainPanel.createOrShow(extUri, '/repo');
    await dispatch({ type: 'getLog', payload: {} });
    expect(lastLog().simplifyGraph).toBe(true);
    expect(lastLog().collapsedCount).toEqual({ M: 2 });
  });
});

describe('MainPanel status-only refresh', () => {
  type Refresh = { refreshAll(scope?: 'full' | 'status'): Promise<void> };
  const uncommitted = { ...commit('UNCOMMITTED'), subject: 'Uncommitted changes (1)' };

  it('swaps only the uncommitted row into the last log, without git log', async () => {
    H.git.log.mockResolvedValue([commit('a'), commit('b')]);
    await dispatch({ type: 'getLog', payload: {} });
    H.git.log.mockClear();
    H.git.uncommittedRow.mockResolvedValue(uncommitted);

    await (MainPanel.currentPanel as unknown as Refresh).refreshAll('status');

    expect(H.git.log).not.toHaveBeenCalled();
    const hashes = (postedOfType('logData').at(-1)!.payload!.commits as Array<{ hash: string }>).map(c => c.hash);
    expect(hashes).toEqual(['UNCOMMITTED', 'a', 'b']);

    // The row disappearing (changes committed elsewhere or reverted) drops it.
    H.git.uncommittedRow.mockResolvedValue(null);
    await (MainPanel.currentPanel as unknown as Refresh).refreshAll('status');
    const after = (postedOfType('logData').at(-1)!.payload!.commits as Array<{ hash: string }>).map(c => c.hash);
    expect(after).toEqual(['a', 'b']);
  });

  it('sends only the row when it stays, and nothing when it is unchanged', async () => {
    H.git.log.mockResolvedValue([uncommitted, commit('a'), commit('b')]);
    H.git.uncommittedRow.mockResolvedValue(uncommitted);
    await dispatch({ type: 'getLog', payload: {} });
    const logsBefore = postedOfType('logData').length;
    const panel = MainPanel.currentPanel as unknown as Refresh;

    await panel.refreshAll('status'); // same count
    expect(postedOfType('uncommittedRow')).toHaveLength(0);

    const two = { ...uncommitted, subject: 'Uncommitted changes (2)' };
    H.git.uncommittedRow.mockResolvedValue(two);
    await panel.refreshAll('status');
    expect(postedOfType('uncommittedRow').map(m => m.payload)).toEqual([{ row: two }]);
    expect(postedOfType('logData')).toHaveLength(logsBefore);

    // The kept log carries the new row, so a later view toggle shows it.
    await dispatch({ type: 'setSimplifyGraph', payload: { enabled: false } });
    const shown = postedOfType('logData').at(-1)!.payload!.commits as Array<{ subject: string }>;
    expect(shown[0].subject).toBe('Uncommitted changes (2)');
  });

  it('keeps the row it read while Simplify was toggled', async () => {
    H.git.log.mockResolvedValue([commit('a'), commit('b')]);
    await dispatch({ type: 'getLog', payload: {} });
    let finish!: (row: unknown) => void;
    H.git.uncommittedRow.mockImplementationOnce(() => new Promise(r => { finish = r as (row: unknown) => void; }));
    const refresh = (MainPanel.currentPanel as unknown as Refresh).refreshAll('status');
    await vi.waitFor(() => expect(finish).toBeDefined());
    await dispatch({ type: 'setSimplifyGraph', payload: { enabled: true } });
    finish(uncommitted);
    await refresh;
    expect((postedOfType('logData').at(-1)!.payload!.commits as Array<{ hash: string }>)[0].hash).toBe('UNCOMMITTED');
  });

  it('posts nothing when a clean tree stays clean', async () => {
    H.git.log.mockResolvedValue([commit('a')]);
    await dispatch({ type: 'getLog', payload: {} });
    const before = H.panel!.webview.postMessage.mock.calls.length;
    await (MainPanel.currentPanel as unknown as Refresh).refreshAll('status');
    expect(H.panel!.webview.postMessage.mock.calls.length).toBe(before);
  });

  it('falls back to git log before the first getLog', async () => {
    await (MainPanel.currentPanel as unknown as Refresh).refreshAll('status');
    expect(H.git.log).toHaveBeenCalled();
  });
});

describe('MainPanel compare mode loads diffs per file', () => {
  it('compareCommits posts the file list without diffs', async () => {
    H.git.diffFiles.mockResolvedValue([{ path: 'a.ts', status: 'M' }]);
    await dispatch({ type: 'compareCommits', payload: { ref1: 'r1', ref2: 'r2' } });
    expect(H.git.diffCommits).not.toHaveBeenCalled();
    const msg = postedOfType('commitDiffData').at(-1)!.payload!;
    expect(msg.files).toEqual([{ path: 'a.ts', status: 'M' }]);
    expect(msg.diffs).toBeUndefined();
  });

  it('compareToWorking posts the file list without diffs', async () => {
    await dispatch({ type: 'compareToWorking', payload: { hash: 'h' } });
    expect(H.git.diffCommitToWorking).not.toHaveBeenCalled();
    expect(postedOfType('commitDiffData')).toHaveLength(1);
  });

  it('getCompareFileDiff diffs one file between two refs, passing a rename\'s old path', async () => {
    H.git.diffCommits.mockResolvedValue([{ file: 'new.ts', newFile: 'new.ts', oldFile: 'old.ts', hunks: [] }]);
    await dispatch({ type: 'getCompareFileDiff', payload: { ref1: 'r1', ref2: 'r2', file: 'new.ts', oldPath: 'old.ts' } });
    expect(H.git.diffCommits).toHaveBeenCalledWith('r1', 'r2', ['old.ts', 'new.ts']);
    const msg = postedOfType('fileDiffData').at(-1)!.payload!;
    expect(msg).toMatchObject({ hash: '', file: 'new.ts', compare: { ref1: 'r1', ref2: 'r2' } });
    expect((msg.diff as { file: string }).file).toBe('new.ts');
  });

  it('getCompareFileDiff with no ref2 diffs against the working tree', async () => {
    await dispatch({ type: 'getCompareFileDiff', payload: { ref1: 'h', ref2: null, file: 'a.ts' } });
    expect(H.git.diffCommitToWorking).toHaveBeenCalledWith('h', ['a.ts']);
    expect(postedOfType('fileDiffData').at(-1)!.payload!.diff).toBeNull();
  });
});

describe('MainPanel commit-graph upkeep', () => {
  const reopen = () => {
    (MainPanel.currentPanel as unknown as { dispose?: () => void } | undefined)?.dispose?.();
    (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;
    MainPanel.createOrShow(extUri, '/repo');
  };

  it('writes the commit-graph in the background when the panel opens', () => {
    expect(H.git.ensureCommitGraph).toHaveBeenCalledTimes(1);
  });

  it('checks again after a fetch', async () => {
    H.git.ensureCommitGraph.mockClear();
    await dispatch({ type: 'fetch', payload: {} });
    expect(H.git.ensureCommitGraph).toHaveBeenCalledTimes(1);
  });

  it('does nothing when gitGraphPlus.autoWriteCommitGraph is off', () => {
    H.config = { autoWriteCommitGraph: false };
    H.git.ensureCommitGraph.mockClear();
    reopen();
    expect(H.git.ensureCommitGraph).not.toHaveBeenCalled();
  });
});

describe('MainPanel pipelines', () => {
  it('looks at the pipelines once the graph and its refs are there, and starts over on a repo switch', async () => {
    H.git.head.mockResolvedValue({ detached: false, hash: 'a'.repeat(40) });
    H.git.remotes.mockResolvedValue([{ name: 'origin', fetchUrl: 'https://bitbucket.org/o/r' }]);
    await dispatch({ type: 'getBranches' });
    expect(postedOfType('pipelinesData')).toEqual([]);
    await dispatch({ type: 'getLog', payload: {} });
    await vi.waitFor(() => expect(postedOfType('pipelinesData').at(-1)?.payload).toMatchObject({ state: 'unsupported', host: 'bitbucket.org' }));
    H.git.remotes.mockResolvedValue([{ name: 'origin', fetchUrl: 'https://codeberg.org/o/r' }]);
    await MainPanel.currentPanel!.switchRepo('/other');
    await vi.waitFor(() => expect(postedOfType('pipelinesData').at(-1)?.payload).toMatchObject({ host: 'codeberg.org' }));
  });
});
