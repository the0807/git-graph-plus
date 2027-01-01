import { beforeEach, describe, it, expect, vi, afterEach } from 'vitest';

// MainPanel hosts the webview and routes ~80 message types to GitService. We
// can't run a real WebviewPanel, but with a vscode mock (panel + webview) and a
// controllable GitService we can capture the onDidReceiveMessage handler and
// assert the routing, refresh, sequence-guard, and error-handling behaviour.
// This file: construction, settings and the data posted on open; the others
// cover messages, refreshes and reveals.
vi.mock('vscode', async () => (await import('./MainPanel.mocks')).vscodeMock());
vi.mock('../../git/git-service', async orig => (await import('./MainPanel.mocks')).gitServiceMock(await orig()));
vi.mock('../../services/file-watcher', async () => (await import('./MainPanel.mocks')).fileWatcherMock());
vi.mock('../../services/repo-discovery', async () => (await import('./MainPanel.mocks')).repoDiscoveryMock());
vi.mock('../../services/vscode-git-bridge', async orig => (await import('./MainPanel.mocks')).gitBridgeMock(await orig()));
vi.mock('../../services/file-icon-theme', async () => (await import('./MainPanel.mocks')).fileIconThemeMock());

import { MainPanel } from '../MainPanel';
import { posted, postedOfType, dispatch, useMainPanelHarness } from './MainPanel.helpers';
import { H } from './MainPanel.mocks';
import { commit } from '../../git/__tests__/commit-fixture';
import { localRepoHost } from '../../git/local-repo-host';
import { AvatarCache } from '../../services/avatar-cache';

useMainPanelHarness();

describe('MainPanel construction', () => {
  it('creates a webview panel, sets its html, and posts the locale', () => {
    expect(H.panel).not.toBeNull();
    expect(H.panel!.webview).toBeDefined();
    expect(postedOfType('setLocale').length).toBeGreaterThan(0);
  });

  it('bakes the posted locale into <html lang> so the first paint is localized', () => {
    const locale = postedOfType('setLocale')[0]?.payload?.locale as string;
    const html = (H.panel!.webview as unknown as { html: string }).html;
    expect(html).toContain(`<html lang="${locale.replace(/[^A-Za-z0-9_-]/g, '') || 'en'}">`);
  });

  // The raw git detail goes to the output channel; the user sees one localized line.
  it('reports a non-fatal git warning with a localized message, not the raw text', () => {
    const handler = vi.mocked(H.git.setWarningHandler).mock.calls.at(-1)![0] as (m: string) => void;
    handler('failed to get remote names: fatal: bad config');
    expect(postedOfType('error').at(-1)!.payload).toEqual({ message: 'backgroundTaskFailed' });
  });

  it('posts the auto-load-history setting on init (default on)', () => {
    expect(postedOfType('setAutoLoadHistory').at(-1)?.payload).toEqual({ enabled: true });
  });

  it('says again which files have a preview when the extensions change', () => {
    const before = postedOfType('setHostFeatures').length;
    expect(postedOfType('setHostFeatures').at(-1)?.payload).toMatchObject({ previewExtensions: [] });
    H.extensionsListener!();
    expect(postedOfType('setHostFeatures')).toHaveLength(before + 1);
  });

  it('posts the commit details default tab on init (default commit)', () => {
    expect(postedOfType('setCommitDetailsDefaultTab').at(-1)?.payload).toEqual({ tab: 'commit' });
  });

  it('posts the commit details layout on init (default tabs)', () => {
    expect(postedOfType('setCommitDetailsLayout').at(-1)?.payload).toEqual({ layout: 'tabs' });
  });

  // Messages posted while the webview script is still loading are dropped, so
  // the settings sent from the constructor can be lost on first open; the
  // webview says when its listener is attached and gets them again.
  it('loads the themes and link rules once per open, when the webview reports ready', async () => {
    expect(postedOfType('setFileIconTheme')).toHaveLength(0);
    expect(postedOfType('setCommitLinkRules')).toHaveLength(0);
    await dispatch({ type: 'webviewReady' });
    await vi.waitFor(() => expect(postedOfType('setSyntaxTheme')).toHaveLength(1));
    expect(postedOfType('setFileIconTheme')).toHaveLength(1);
    await vi.waitFor(() => expect(postedOfType('setCommitLinkRules')).toHaveLength(1));
  });

  it('re-sends the initial settings when the webview reports ready', async () => {
    H.panel!.webview.postMessage.mockClear();
    await dispatch({ type: 'webviewReady' });
    const types = posted().map(m => m.type);
    for (const type of ['setLocale', 'setDefaults', 'setDateFormat', 'setAvatarMode', 'setGraphStyle', 'setShowSignatureStatus', 'setInteractiveRebaseMode', 'setUiPrefs']) {
      expect(types).toContain(type);
    }
  });
});

describe('MainPanel ui prefs', () => {
  function memento(initial: unknown) {
    const store = new Map<string, unknown>([['gitGraphPlus.uiPrefs', initial]]);
    return {
      store,
      get: (key: string) => store.get(key),
      update: (key: string, value: unknown) => { store.set(key, value); return Promise.resolve(); },
      keys: () => [...store.keys()],
    } as unknown as import('vscode').Memento & { store: Map<string, unknown> };
  }
  afterEach(() => { MainPanel.setGlobalState(memento(undefined)); });

  it('saves only known values from the webview, keeping the rest of what was saved', async () => {
    const m = memento({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'name', pipelineListWidth: 300, pipelineLogRatio: 0.4, wrapLogLines: true, pipelineListFolded: true, hidePipelineRequests: true, followMessages: false, showFileLines: true, graphColumns: { author: 200, hash: null, date: 90 } });
    MainPanel.setGlobalState(m);
    await dispatch({ type: 'setUiPref', payload: { fileSortKey: 'status', diffMode: 'split', junk: 1 } });
    expect(m.store.get('gitGraphPlus.uiPrefs')).toEqual({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'status', pipelineListWidth: 300, pipelineLogRatio: 0.4, wrapLogLines: true, pipelineListFolded: true, hidePipelineRequests: true, followMessages: false, showFileLines: true, graphColumns: { author: 200, hash: null, date: 90 } });
  });

  it('sends the defaults in place of a saved value that is not a known one', async () => {
    MainPanel.setGlobalState(memento({ diffMode: 7, fileViewMode: 'list' }));
    H.panel!.webview.postMessage.mockClear();
    await dispatch({ type: 'webviewReady' });
    expect(postedOfType('setUiPrefs').at(-1)?.payload).toEqual({ diffMode: 'inline', fileViewMode: 'list', fileSortKey: 'path', pipelineListWidth: 240, pipelineLogRatio: null, wrapLogLines: false, pipelineListFolded: false, hidePipelineRequests: false, followMessages: true, showFileLines: false, graphColumns: { author: null, hash: null, date: null } });
  });
});

describe('MainPanel getBranches', () => {
  it('drops a branch read that a repo switch overtook', async () => {
    let answer!: (b: never[]) => void;
    H.git.branches.mockImplementationOnce(() => new Promise(r => { answer = r; }));
    const before = postedOfType('branchData').length;
    const pending = dispatch({ type: 'getBranches' });
    await vi.waitFor(() => expect(answer).toBeDefined());
    await MainPanel.currentPanel!.switchRepo('/repo-b');
    const afterSwitch = postedOfType('branchData').length;
    answer([]);
    await pending;
    // Nothing from the old repo's read lands after the switch.
    expect(afterSwitch).toBe(before);
    expect(postedOfType('branchData').length).toBe(afterSwitch);
  });
});

describe('MainPanel LFS data (issue #70)', () => {
  const lfsFile = { oid: 'o1', path: 'a.bin' };
  const lock = { path: 'a.bin', owner: 'alice', id: 'L1' };

  it('posts files and locks when the repo tracks LFS files', async () => {
    H.git.lfsLsFiles.mockResolvedValue([lfsFile]);
    H.git.lfsLocks.mockResolvedValue([lock]);

    await dispatch({ type: 'getLfsFiles' });

    expect(postedOfType('lfsData').at(-1)!.payload).toEqual({ files: [lfsFile], locks: [lock] });
    expect(H.git.resetLfsLocksBackoff).not.toHaveBeenCalled();
  });

  it('drops an LFS answer that a repo switch overtook', async () => {
    let answer!: (files: typeof lfsFile[]) => void;
    H.git.lfsLsFiles.mockImplementationOnce(() => new Promise(r => { answer = r; }));
    const pending = dispatch({ type: 'getLfsFiles' });
    await vi.waitFor(() => expect(answer).toBeDefined());
    await MainPanel.currentPanel!.switchRepo('/repo-b');
    answer([lfsFile]);
    await pending;
    expect(postedOfType('lfsData').some(m => (m.payload as { files: unknown[] }).files.length > 0)).toBe(false);
  });

  it('never asks the lock server when the repo has no LFS files', async () => {
    await dispatch({ type: 'getLfsFiles' });

    expect(H.git.lfsLocks).not.toHaveBeenCalled();
    expect(postedOfType('lfsData').at(-1)!.payload).toEqual({ files: [], locks: [] });
  });

  it('a manual refresh (recheckLocks) clears the lock backoff before asking', async () => {
    H.git.lfsLsFiles.mockResolvedValue([lfsFile]);

    await dispatch({ type: 'getLfsFiles', payload: { recheckLocks: true } });

    expect(H.git.resetLfsLocksBackoff).toHaveBeenCalled();
    expect(H.git.resetLfsLocksBackoff.mock.invocationCallOrder[0])
      .toBeLessThan(H.git.lfsLocks.mock.invocationCallOrder[0]);
  });

  it('reuses the files and locks across commit clicks', async () => {
    H.git.lfsLsFiles.mockResolvedValue([lfsFile]);
    H.git.lfsLocks.mockResolvedValue([lock]);
    await dispatch({ type: 'getLfsFiles' });
    await dispatch({ type: 'getLfsFiles' });
    expect(H.git.lfsLsFiles).toHaveBeenCalledTimes(1);
    expect(H.git.lfsLocks).toHaveBeenCalledTimes(1);
    expect(postedOfType('lfsData')).toHaveLength(2);
  });

  it('asks again after a repo change, a manual refresh, or a failure', async () => {
    H.git.lfsLsFiles.mockResolvedValue([lfsFile]);
    H.git.lfsLocks.mockResolvedValue([lock]);
    await dispatch({ type: 'getLfsFiles' });
    const panel = MainPanel.currentPanel as unknown as { onRepoChanged(what: string): Promise<void> };
    // A save re-reads the files but keeps the locks: no lock server call.
    await panel.onRepoChanged('status');
    await dispatch({ type: 'getLfsFiles' });
    expect(H.git.lfsLsFiles).toHaveBeenCalledTimes(2);
    expect(H.git.lfsLocks).toHaveBeenCalledTimes(1);
    expect(postedOfType('lfsData').at(-1)!.payload).toEqual({ files: [lfsFile], locks: [lock] });
    // A ref change asks the server again.
    await panel.onRepoChanged('refs');
    await dispatch({ type: 'getLfsFiles' });
    expect(H.git.lfsLocks).toHaveBeenCalledTimes(2);
    H.git.lfsLocks.mockResolvedValue([]);
    await dispatch({ type: 'getLfsFiles', payload: { recheckLocks: true } });
    expect(H.git.lfsLsFiles).toHaveBeenCalledTimes(4);

    H.git.lfsLsFiles.mockRejectedValueOnce(new Error('lfs broke'));
    await dispatch({ type: 'getLfsFiles', payload: { recheckLocks: true } });
    await dispatch({ type: 'getLfsFiles' });
    expect(H.git.lfsLsFiles).toHaveBeenCalledTimes(6);
    expect(postedOfType('lfsData').at(-1)!.payload).toEqual({ files: [lfsFile], locks: [] });
  });

  it.each(['lfsLock', 'lfsUnlock'])('%s reports success and re-posts LFS data', async (type) => {
    H.git.lfsLsFiles.mockResolvedValue([lfsFile]);
    H.git.lfsLocks.mockResolvedValue([lock]);

    await dispatch({ type: 'getLfsFiles' });
    H.git.lfsLocks.mockResolvedValue([]);
    await dispatch({ type, payload: { file: 'a.bin' } });

    expect(postedOfType('operationComplete').at(-1)!.payload).toEqual({ operation: type });
    // Fresh from the lock server, not the cached answer.
    expect(postedOfType('lfsData').at(-1)!.payload).toEqual({ files: [lfsFile], locks: [] });
  });
});

describe('MainPanel file icon theme', () => {
  it('posts the loaded file icon theme to the webview once it is ready', async () => {
    await dispatch({ type: 'webviewReady' });
    await vi.waitFor(() => expect(postedOfType('setFileIconTheme').length).toBeGreaterThan(0));
    const msg = postedOfType('setFileIconTheme').at(-1)!;
    expect(msg.payload!.theme).toEqual({ iconUris: { file: 'uri:file' } });
    expect(msg.payload!.kind).toBe('dark');
  });
});

describe('MainPanel tree settings', () => {
  it('posts the workbench tree indent settings on open', () => {
    expect(postedOfType('setTreeSettings').at(-1)!.payload).toEqual({ indent: 8, renderIndentGuides: 'onHover' });
  });
});

describe('MainPanel syntax highlighting data', () => {
  it('posts the syntax theme and language maps once the webview is ready', async () => {
    await dispatch({ type: 'webviewReady' });
    await vi.waitFor(() => expect(postedOfType('setSyntaxTheme').length).toBeGreaterThan(0));
    expect(postedOfType('setSyntaxTheme').at(-1)!.payload).toEqual({
      theme: null,
      languages: { languageByFileName: {}, languageByExtension: {} },
    });
  });

  it('answers getGrammar with grammarData for the same request id', async () => {
    await dispatch({ type: 'getGrammar', payload: { requestId: 7, languageId: 'lua' } });
    expect(postedOfType('grammarData').at(-1)!.payload).toEqual({ requestId: 7, languageId: 'lua', registrations: null });
  });
});

describe('MainPanel show reflog commits (#64)', () => {
  it('posts the setting to the webview on open', () => {
    expect(postedOfType('setShowReflogCommits').at(-1)!.payload).toEqual({ enabled: false });
  });

  it('passes includeReflog from the setting to log()', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    expect(H.git.log.mock.calls.at(-1)![0]).toMatchObject({ includeReflog: false });

    H.config.showReflogCommits = true;
    await dispatch({ type: 'getLog', payload: {} });
    expect(H.git.log.mock.calls.at(-1)![0]).toMatchObject({ includeReflog: true });
  });

  it('toggle writes the user setting globally by default', async () => {
    await dispatch({ type: 'toggleReflogCommits', payload: { enabled: true } });
    expect(H.configUpdate).toHaveBeenCalledWith('showReflogCommits', true, 1);
  });

  it('toggle writes the workspace value when the workspace defines one', async () => {
    H.configScopes.showReflogCommits = { workspaceValue: true };
    await dispatch({ type: 'toggleReflogCommits', payload: { enabled: false } });
    expect(H.configUpdate).toHaveBeenCalledWith('showReflogCommits', false, 2);
  });
});

describe('MainPanel avatars setting', () => {
  it('resolves online avatars through the shared AvatarCache', async () => {
    const get = vi.spyOn(AvatarCache.prototype, 'get').mockResolvedValue('data:image/png;base64,AAAA');
    await dispatch({ type: 'getAvatars', payload: { emails: ['a@x.com'] } });
    expect(get).toHaveBeenCalledWith('a@x.com');
    expect(postedOfType('avatarData').at(-1)!.payload).toEqual({ email: 'a@x.com', mode: 'online', dataUri: 'data:image/png;base64,AAAA' });
    get.mockRestore();
  });

  it('generates local avatars without touching the AvatarCache', async () => {
    const get = vi.spyOn(AvatarCache.prototype, 'get');
    H.config.avatars = 'local';
    await dispatch({ type: 'getAvatars', payload: { emails: ['a@x.com'] } });
    expect(get).not.toHaveBeenCalled();
    const payload = postedOfType('avatarData').at(-1)!.payload!;
    expect(payload.mode).toBe('local');
    expect(payload.dataUri).toMatch(/^data:image\/svg\+xml;base64,/);
    get.mockRestore();
  });

  it('answers each email of one request on its own', async () => {
    const get = vi.spyOn(AvatarCache.prototype, 'get').mockImplementation(async email => `data:${email}`);
    await dispatch({ type: 'getAvatars', payload: { emails: ['a@x.com', 'b@x.com'] } });
    expect(postedOfType('avatarData').map(m => m.payload)).toEqual([
      { email: 'a@x.com', mode: 'online', dataUri: 'data:a@x.com' },
      { email: 'b@x.com', mode: 'online', dataUri: 'data:b@x.com' },
    ]);
    get.mockRestore();
  });

  it('replies with no image when avatars are off', async () => {
    const get = vi.spyOn(AvatarCache.prototype, 'get');
    H.config.avatars = 'off';
    await dispatch({ type: 'getAvatars', payload: { emails: ['a@x.com'] } });
    expect(get).not.toHaveBeenCalled();
    expect(postedOfType('avatarData').at(-1)!.payload).toEqual({ email: 'a@x.com', mode: 'off', dataUri: null });
    get.mockRestore();
  });
});

describe('MainPanel lazy signature status (#73)', () => {
  it('never asks log() for signature verification', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    expect(H.git.log.mock.calls.at(-1)![0]).not.toHaveProperty('includeSignature');
  });

  it('answers getSignatureStatuses with signatureStatuses', async () => {
    H.git.getSignatureStatuses.mockResolvedValue({ abc: 'good' });
    await dispatch({ type: 'getSignatureStatuses', payload: { hashes: ['abc'] } });
    expect(H.git.getSignatureStatuses).toHaveBeenCalledWith(['abc']);
    expect(postedOfType('signatureStatuses').at(-1)!.payload).toEqual({ statuses: { abc: 'good' }, requested: ['abc'] });
  });

  it('posts the showSignatureStatus setting on open (default true)', () => {
    expect(postedOfType('setShowSignatureStatus').at(-1)!.payload).toEqual({ enabled: true });
  });
});

describe('MainPanel pinned branches', () => {
  const store = new Map<string, unknown>();
  beforeEach(() => {
    store.clear();
    MainPanel.setGlobalState({
      get: (key: string) => store.get(key),
      update: (key: string, value: unknown) => {
        if (value === undefined) store.delete(key); else store.set(key, value);
        return Promise.resolve();
      },
      keys: () => [...store.keys()],
    } as unknown as import('vscode').Memento);
    H.git.log.mockResolvedValue([commit('c1')] as never);
  });
  const pins = () => postedOfType('logData').at(-1)!.payload!.pinnedBranches;
  const pin = (branches: unknown) => dispatch({ type: 'setPinnedBranches', payload: { branches } });

  it('saves them and shows the graph again without git log', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    H.git.log.mockClear();
    await pin(['refs/heads/main', 'refs/remotes/origin/dev']);
    expect(H.git.log).not.toHaveBeenCalled();
    expect(pins()).toEqual(['refs/heads/main', 'refs/remotes/origin/dev']);
    await pin([]);
    expect(pins()).toEqual([]);
    expect(store.size).toBe(0);
  });

  it('takes only branches, each once', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    await pin(['refs/heads/main', 'refs/heads/main', 'refs/tags/v1', '--all', 3]);
    expect(pins()).toEqual(['refs/heads/main']);
    await pin('refs/heads/main');
    expect(pins()).toEqual([]);
  });

  it('keeps a renamed branch pinned, in its place', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    await pin(['refs/heads/main', 'refs/heads/dev']);
    await dispatch({ type: 'renameBranch', payload: { oldName: 'main', newName: 'trunk' } });
    expect([...store.values()]).toEqual([['refs/heads/trunk', 'refs/heads/dev']]);
  });

  it('keeps each repository its own', async () => {
    H.repos = [{ path: '/repo', name: 'repo', type: 'root' }, { path: '/other', name: 'other', type: 'root' }];
    await dispatch({ type: 'getRepoList', payload: { rescan: true } });
    await dispatch({ type: 'getLog', payload: {} });
    await pin(['refs/heads/main']);
    await dispatch({ type: 'switchRepo', payload: { path: '/other' } });
    await dispatch({ type: 'getLog', payload: {} });
    expect(pins()).toEqual([]);
    await dispatch({ type: 'switchRepo', payload: { path: '/repo' } });
    await dispatch({ type: 'getLog', payload: {} });
    expect(pins()).toEqual(['refs/heads/main']);
  });
});

describe('MainPanel in a tab that was hidden for a while', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('reads what changed once it is shown, and lets the sidebar read the refs itself', async () => {
    vi.useFakeTimers();
    // A refresh looks at the git config first, and fake timers don't wait for the disk.
    vi.spyOn(localRepoHost, 'gitDirs').mockResolvedValue({ gitDir: '/repo/.git', commonDir: '/repo/.git' });
    vi.spyOn(localRepoHost, 'stat').mockResolvedValue(null);
    const unread = MainPanel.onRefsUnread = vi.fn();
    const panel = MainPanel.currentPanel as unknown as { onRepoChanged(what: string): Promise<void> };
    const setVisible = (visible: boolean) => { Object.assign(H.panel!, { visible }); H.viewStateChanged!(); };
    const reads = () => H.git.log.mock.calls.length;
    setVisible(false);
    await panel.onRepoChanged('refs');
    const before = reads();
    expect(before).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(30_000);
    await panel.onRepoChanged('status');
    expect(unread).not.toHaveBeenCalled();
    await panel.onRepoChanged('refs');
    await panel.onRepoChanged('status');
    expect(unread.mock.calls).toEqual([['/repo']]);
    expect(reads()).toBe(before);

    setVisible(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(reads()).toBe(before + 1);
    expect(postedOfType('repoChanged').at(-1)!.payload).toEqual({ what: 'refs' });
    setVisible(false);
    setVisible(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(reads()).toBe(before + 1);
  });
});
