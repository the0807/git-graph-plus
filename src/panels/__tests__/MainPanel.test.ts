import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resolve as resolvePath } from 'path';
import type { BisectState } from '../../git/types';

// MainPanel hosts the webview and routes ~80 message types to GitService. We
// can't run a real WebviewPanel, but with a vscode mock (panel + webview) and a
// controllable GitService we can capture the onDidReceiveMessage handler and
// assert the routing, refresh, sequence-guard, and error-handling behaviour.
const H = vi.hoisted(() => {
  const git: Record<string, ReturnType<typeof vi.fn>> = {
    log: vi.fn(async () => []),
    logPinnedCommit: vi.fn(async () => []),
    getSignatureStatuses: vi.fn(async (_h: string[]) => ({} as Record<string, string>)),
    searchByHash: vi.fn(async () => null),
    shortHash: vi.fn(async (h: string) => h.slice(0, 7)),
    branches: vi.fn(async () => []),
    head: vi.fn(async () => ({ detached: false, hash: '' })),
    tags: vi.fn(async () => []),
    remotes: vi.fn(async () => []),
    stashList: vi.fn(async () => []),
    worktreeList: vi.fn(async () => []),
    bisectStatus: vi.fn(async () => null as BisectState | null),
    merge: vi.fn(async () => {}),
    rebase: vi.fn(async () => {}),
    deleteBranch: vi.fn(async () => {}),
    fastForwardRef: vi.fn(async () => {}),
    stashPop: vi.fn(async () => {}),
    showCommitDiff: vi.fn(async () => []),
    showCommitFiles: vi.fn(async () => []),
    openExternalDiff: vi.fn(async () => 'launched'),
    resolveDiffBaseRef: vi.fn(async () => 'parentsha'),
    getEmptyTreeRef: vi.fn(async () => '4b825dc642cb6eb9a060e54bf8d69288fbee4904'),
    fileExistsAtRef: vi.fn(async () => true),
    getConflictFiles: vi.fn(async () => []),
    getOperationState: vi.fn(async () => ({ type: null })),
    continueOperation: vi.fn(async () => {}),
    abortOperation: vi.fn(async () => {}),
    getRemoteUrl: vi.fn(async () => ''),
    getRemoteWebSourceUrl: vi.fn(async () => ''),
    getReflog: vi.fn(async () => ({ entries: [], hasMore: false })),
    stats: vi.fn(async () => ({ byAuthor: [], byWeekdayHour: [] })),
    stashSave: vi.fn(async () => {}),
    stashTop: vi.fn(async () => null as string | null),
    existingRefs: vi.fn(async (refs: string[]) => refs),
    checkout: vi.fn(async () => {}),
    pull: vi.fn(async () => {}),
    push: vi.fn(async () => ''),
    pushCurrentBranch: vi.fn(async () => ({ pushed: true })),
    pushCommit: vi.fn(async () => ({ pushed: true })),
    predictCherryPickConflicts: vi.fn(async () => ({ hasConflict: true, files: ['a.ts'] })),
    setRemoteUrl: vi.fn(async () => {}),
    setWarningHandler: vi.fn(),
    setAuthRetryHandler: vi.fn(),
    setExtraEnv: vi.fn(),
    setDefaultTimeout: vi.fn(),
    setFallbackEncoding: vi.fn(),
    lfsLsFiles: vi.fn(async () => []),
    lfsLocks: vi.fn(async () => []),
    lfsLock: vi.fn(async () => ''),
    lfsUnlock: vi.fn(async () => ''),
    resetLfsLocksBackoff: vi.fn(),
    uncommittedRow: vi.fn(async () => null),
    invalidateReads: vi.fn(),
    diffFiles: vi.fn(async () => []),
    diffCommits: vi.fn(async () => []),
    diffCommitToWorking: vi.fn(async () => []),
    ensureCommitGraph: vi.fn(async () => 'up-to-date'),
    fetch: vi.fn(async () => ''),
  };
  return {
    git,
    messageHandler: null as null | ((m: unknown) => unknown),
    panel: null as null | { webview: { postMessage: ReturnType<typeof vi.fn> } },
    repos: [] as Array<{ path: string; name: string; type: string }>,
    // Values the mocked getConfiguration returns (default otherwise): gitGraphPlus.*
    // keys are unprefixed, other sections are keyed as `section.key` (e.g. git.mergeEditor).
    config: {} as Record<string, unknown>,
    // Scopes reported by inspect(): which levels define a key.
    configScopes: {} as Record<string, { workspaceValue?: unknown; workspaceFolderValue?: unknown }>,
    configUpdate: vi.fn(async (_k: string, _v: unknown, _t: unknown) => {}),
    gitApiRepos: [] as string[],
    // The panel's file watcher callback and configuration listener.
    watcherOnChange: null as null | ((what: string) => void),
    watcherSuppress: vi.fn(),
    configListener: null as null | ((e: { affectsConfiguration(key: string): boolean }) => void),
  };
});

vi.mock('vscode', () => {
  const makePanel = () => {
    const webview = {
      html: '',
      options: {},
      cspSource: 'vscode-webview:',
      asWebviewUri: (u: unknown) => u,
      postMessage: vi.fn(),
      onDidReceiveMessage: (cb: (m: unknown) => unknown) => { H.messageHandler = cb; return { dispose() {} }; },
    };
    const panel = {
      webview,
      onDidDispose: () => ({ dispose() {} }),
      reveal: vi.fn(),
      dispose: vi.fn(),
      iconPath: undefined as unknown,
      viewColumn: 1,
    };
    H.panel = panel;
    return panel;
  };
  return {
    window: {
      createWebviewPanel: vi.fn(makePanel),
      activeTextEditor: undefined,
      showInformationMessage: vi.fn(),
      showWarningMessage: vi.fn(),
      showErrorMessage: vi.fn(async () => undefined),
      showSaveDialog: vi.fn(async () => undefined),
      showTextDocument: vi.fn(async () => undefined),
    },
    workspace: {
      getConfiguration: (section?: string) => ({
        get: (k: string, d?: unknown) => {
          const key = section && section !== 'gitGraphPlus' ? `${section}.${k}` : k;
          return key in H.config ? H.config[key] : d;
        },
        inspect: (k: string) => H.configScopes[k] ?? {},
        update: (k: string, v: unknown, t: unknown) => H.configUpdate(k, v, t),
      }),
      getWorkspaceFolder: () => ({ uri: { fsPath: '/repo' } }),
      workspaceFolders: [{ uri: { fsPath: '/repo' } }],
      onDidChangeConfiguration: (cb: (e: { affectsConfiguration(key: string): boolean }) => void) => { H.configListener = cb; return { dispose() {} }; },
      fs: { writeFile: vi.fn(async () => {}) },
    },
    commands: { executeCommand: vi.fn() },
    extensions: {
      all: [],
      getExtension: vi.fn((id: string) => {
        if (id !== 'vscode.git') return undefined;
        const extensionExports = {
          getAPI: () => ({
            repositories: H.gitApiRepos.map(repoPath => ({ rootUri: { fsPath: repoPath } })),
          }),
        };
        return {
          isActive: true,
          exports: extensionExports,
          activate: vi.fn(async () => extensionExports),
        };
      }),
    },
    l10n: { t: (k: string) => k },
    env: { language: 'en', clipboard: { writeText: vi.fn() }, openExternal: vi.fn(async () => true) },
    Uri: {
      joinPath: () => ({}),
      file: (p: string) => ({ fsPath: p, with(o: object) { return { ...this, ...o }; } }),
      parse: (s: string) => ({ toString: () => s, with: () => ({}) }),
    },
    ViewColumn: { One: 1, Active: -1 },
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
  };
});

vi.mock('../../git/git-service', async (orig) => {
  const actual = await orig<typeof import('../../git/git-service')>();
  return { ...actual, GitService: vi.fn(() => H.git) };
});
vi.mock('../../services/file-watcher', () => ({
  FileWatcher: class {
    enabled = true;
    constructor(_repo: string, onChange: (what: string) => void) { H.watcherOnChange = onChange; }
    suppress() { H.watcherSuppress(); }
    dispose() {}
  },
}));
vi.mock('../../services/repo-discovery', () => ({ RepoDiscoveryService: { discoverRepos: vi.fn(async () => H.repos), clearCache: vi.fn() } }));
// The real getBuiltinGitApi reads the vscode.git extension mocked above.
vi.mock('../../services/vscode-git-bridge', async importOriginal => ({
  ...await importOriginal<typeof import('../../services/vscode-git-bridge')>(),
  triggerVSCodeGitAuth: vi.fn(async () => false),
  watchBuiltinGitStatus: vi.fn(() => ({ dispose() {} })),
}));
vi.mock('../../services/file-icon-theme', () => ({
  loadFileIconTheme: vi.fn(async () => ({ theme: { iconUris: { file: 'uri:file' } }, resourceRoot: '/icons' })),
  fileIconThemeRoots: () => ['/icons'],
}));

import { MainPanel } from '../MainPanel';
import { commit } from '../../git/__tests__/commit-fixture';
import { GitError } from '../../git/git-service';
import { RepoDiscoveryService } from '../../services/repo-discovery';
import type { RepoInfo } from '../../git/types';
import { AvatarCache } from '../../services/avatar-cache';

const extUri = { fsPath: '/ext' } as unknown as import('vscode').Uri;

function posted() {
  return (H.panel!.webview.postMessage.mock.calls.map(c => c[0])) as Array<{ type: string; payload?: Record<string, unknown> }>;
}
function postedOfType(type: string) {
  return posted().filter(m => m.type === type);
}
async function dispatch(msg: unknown) {
  await H.messageHandler!(msg);
}

beforeEach(() => {
  vi.clearAllMocks();
  // Reset default git behaviour after clearAllMocks wiped implementations.
  for (const k of Object.keys(H.git)) H.git[k].mockReset();
  H.git.log.mockResolvedValue([]);
  H.git.logPinnedCommit.mockResolvedValue([]);
  H.git.searchByHash.mockResolvedValue(null);
  H.git.branches.mockResolvedValue([]);
  H.git.tags.mockResolvedValue([]);
  H.git.remotes.mockResolvedValue([]);
  H.git.stashList.mockResolvedValue([]);
  H.git.worktreeList.mockResolvedValue([]);
  H.git.bisectStatus.mockResolvedValue(null);
  H.git.getOperationState.mockResolvedValue({ type: null });
  H.git.getConflictFiles.mockResolvedValue([]);
  H.git.getRemoteUrl.mockResolvedValue('');
  H.git.getRemoteWebSourceUrl.mockResolvedValue('');
  H.git.getReflog.mockResolvedValue({ entries: [], hasMore: false });
  H.git.stats.mockResolvedValue({ byAuthor: [], byWeekdayHour: [] });
  H.git.showCommitDiff.mockResolvedValue([]);
  H.git.openExternalDiff.mockResolvedValue('launched');
  H.git.fileExistsAtRef.mockResolvedValue(true);
  H.git.getEmptyTreeRef.mockResolvedValue('4b825dc642cb6eb9a060e54bf8d69288fbee4904');
  H.git.lfsLsFiles.mockResolvedValue([]);
  H.git.lfsLocks.mockResolvedValue([]);
  H.git.uncommittedRow.mockResolvedValue(null);
  H.git.diffFiles.mockResolvedValue([]);
  H.git.diffCommits.mockResolvedValue([]);
  H.git.diffCommitToWorking.mockResolvedValue([]);
  H.git.ensureCommitGraph.mockResolvedValue('up-to-date');
  H.git.fetch.mockResolvedValue('');
  H.git.stashTop.mockResolvedValue(null);
  H.git.existingRefs.mockImplementation(async (refs: string[]) => refs);
  H.repos = [{ path: '/repo', name: 'repo', type: 'root' }];
  // Graph view state is saved on dispose and restored by the next panel; reset
  // it so one test's Simplify/collapse doesn't leak into the next.
  // The filters, the queued modal, reveal and conflicts, the sidebar hook and
  // the avatar cache are static too, and dispose() writes the panel's current
  // filters back into them.
  Object.assign(MainPanel as unknown as Record<string, unknown>, {
    savedSimplifyGraph: false,
    savedCollapsedMerges: [],
    savedRemoteFilter: undefined,
    savedBranchFilter: undefined,
    pendingModal: null,
    pendingReveal: null,
    pendingConflicts: false,
    onSidebarRefresh: null,
    avatarCache: undefined,
  });
  H.config = {};
  H.configScopes = {};
  H.gitApiRepos = [];
  (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;
  MainPanel.createOrShow(extUri, '/repo');
});

afterEach(() => {
  (MainPanel.currentPanel as unknown as { dispose?: () => void } | undefined)?.dispose?.();
  (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;
});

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
    expect(H.git.getRemoteWebSourceUrl).not.toHaveBeenCalled();
    await dispatch({ type: 'webviewReady' });
    await vi.waitFor(() => expect(postedOfType('setSyntaxTheme')).toHaveLength(1));
    expect(postedOfType('setFileIconTheme')).toHaveLength(1);
    await vi.waitFor(() => expect(H.git.getRemoteWebSourceUrl).toHaveBeenCalledTimes(1));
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
    const m = memento({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'name' });
    MainPanel.setGlobalState(m);
    await dispatch({ type: 'setUiPref', payload: { fileSortKey: 'status', diffMode: 'split', junk: 1 } });
    expect(m.store.get('gitGraphPlus.uiPrefs')).toEqual({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'status' });
  });

  it('sends the defaults in place of a saved value that is not a known one', async () => {
    MainPanel.setGlobalState(memento({ diffMode: 7, fileViewMode: 'list' }));
    H.panel!.webview.postMessage.mockClear();
    await dispatch({ type: 'webviewReady' });
    expect(postedOfType('setUiPrefs').at(-1)?.payload).toEqual({ diffMode: 'inline', fileViewMode: 'list', fileSortKey: 'path' });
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

    await dispatch({ type: 'openDiff', payload: { file: 'doc.md', commitHash: '2222222' } });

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

    await dispatch({ type: 'openDiff', payload: { file: 'new.md', oldPath: 'old.md', commitHash: '2222222' } });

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
    const done = dispatch({ type: 'openDiff', payload: { file: 'doc.md', commitHash: '2222222' } });
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending.forEach(release => release());
    await done;
  });

  it('openDiff for a file added in a commit diffs the empty tree against the commit (parent lacks it)', async () => {
    const vscode = await import('vscode');
    H.git.resolveDiffBaseRef.mockResolvedValue('1111111111111111111111111111111111111111');
    // The file exists at the commit but not at its parent (it was added there).
    H.git.fileExistsAtRef.mockImplementation(async (ref: string) => ref === '2222222');

    await dispatch({ type: 'openDiff', payload: { file: 'rebase-demo.txt', commitHash: '2222222' } });

    const diffCall = (vscode.commands.executeCommand as ReturnType<typeof vi.fn>).mock.calls
      .find(c => c[0] === 'vscode.diff')!;
    expect(diffCall).toBeDefined();
    const leftRef = JSON.parse((diffCall[1] as { query: string }).query).ref;
    const rightRef = JSON.parse((diffCall[2] as { query: string }).query).ref;
    expect(leftRef).toBe('4b825dc642cb6eb9a060e54bf8d69288fbee4904'); // empty tree (parent has no file)
    expect(rightRef).toBe('2222222');
  });

  it('openExternalDiff launches the difftool for the commit file', async () => {
    await dispatch({ type: 'openExternalDiff', payload: { hash: 'h1', file: 'assets/logo.bin' } });
    expect(H.git.openExternalDiff).toHaveBeenCalledWith('h1', 'assets/logo.bin');
  });

  it('openExternalDiff warns with setup guidance when no difftool is configured', async () => {
    const vscode = await import('vscode');
    H.git.openExternalDiff.mockResolvedValueOnce('none');

    await dispatch({ type: 'openExternalDiff', payload: { hash: 'h1', file: 'logo.bin' } });

    expect(vscode.window.showWarningMessage).toHaveBeenCalledWith('externalDiffToolNotConfigured');
    expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
  });

  it('openExternalDiff says a terminal-only difftool cannot open from here', async () => {
    const vscode = await import('vscode');
    H.git.openExternalDiff.mockResolvedValueOnce('terminal');
    await dispatch({ type: 'openExternalDiff', payload: { hash: 'h1', file: 'logo.bin' } });
    expect(vscode.window.showWarningMessage).toHaveBeenCalledWith('externalDiffToolTerminalOnly');
  });

  it('openExternalDiff shows an error notification when the launch fails', async () => {
    const vscode = await import('vscode');
    H.git.openExternalDiff.mockRejectedValueOnce(new Error('spawn git ENOENT'));

    await dispatch({ type: 'openExternalDiff', payload: { hash: 'h1', file: 'logo.bin' } });

    expect(vscode.window.showErrorMessage).toHaveBeenCalledWith('externalDiffFailed');
  });

  it('revealInExplorer resolves the repo path and runs revealFileInOS', async () => {
    const vscode = await import('vscode');

    await dispatch({ type: 'revealInExplorer', payload: { file: 'src/app.ts' } });

    const call = (vscode.commands.executeCommand as ReturnType<typeof vi.fn>).mock.calls
      .find(c => c[0] === 'revealFileInOS')!;
    expect(call).toBeDefined();
    expect((call[1] as { fsPath: string }).fsPath).toBe(resolvePath('/repo', 'src/app.ts'));
  });

  it('copyFilePath copies the absolute path to the clipboard', async () => {
    const vscode = await import('vscode');

    await dispatch({ type: 'copyFilePath', payload: { file: 'src/app.ts' } });

    expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith(resolvePath('/repo', 'src/app.ts'));
    expect(postedOfType('operationComplete').some(m => m.payload?.operation === 'copied')).toBe(true);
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
    await dispatch({ type: 'merge', payload: { branch: 'feature', squash: true, deleteSource: true } });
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

  it('checkout with stash stashes before checking out', async () => {
    await dispatch({ type: 'checkout', payload: { ref: 'main', localChanges: 'stash' } });
    expect(H.git.stashSave).toHaveBeenCalled();
    expect(H.git.checkout).toHaveBeenCalledWith('main', expect.anything());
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
      'authFailedSsh\n→ authHintSsh', expect.anything(), 'openTerminal', 'showError',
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
    expect(postedOfType('conflictData')[0].payload!.operation).toBe('merge');
  });

  it('names a squash merge conflict as a squash, and a stash conflict (no operation) as a merge', async () => {
    const stopped = new GitError('', 1, ['merge'], 'CONFLICT (content): Merge conflict in a.ts\n');
    H.git.merge.mockRejectedValue(stopped);
    H.git.getConflictFiles.mockResolvedValue(['a.ts']);
    H.git.getOperationState.mockResolvedValue({ type: 'squash' });
    await dispatch({ type: 'merge', payload: { branch: 'x', squash: true } });
    expect(postedOfType('conflictData').at(-1)!.payload!.operation).toBe('squash');

    H.git.getOperationState.mockResolvedValue({ type: null });
    await dispatch({ type: 'merge', payload: { branch: 'x' } });
    expect(postedOfType('conflictData').at(-1)!.payload!.operation).toBe('merge');
  });

  it('scrolls the graph to HEAD when a rebase stops at a conflict, not a merge', async () => {
    const stopped = (op: string) => new GitError('', 1, [op], 'CONFLICT (content): Merge conflict in a.ts\n');
    const revealHead = () => (postedOfType('fullRefresh').at(-1)!.payload as { revealHead?: boolean }).revealHead;
    H.git.getConflictFiles.mockResolvedValue(['a.ts']);

    H.git.rebase.mockRejectedValue(stopped('rebase'));
    H.git.getOperationState.mockResolvedValue({ type: 'rebase' });
    await dispatch({ type: 'rebase', payload: { onto: 'main' } });
    expect(revealHead()).toBe(true);

    H.git.merge.mockRejectedValue(stopped('merge'));
    H.git.getOperationState.mockResolvedValue({ type: 'merge' });
    await dispatch({ type: 'merge', payload: { branch: 'x' } });
    expect(revealHead()).toBeUndefined();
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

// These cover the non-trivial orchestration the simpler route+post+refresh
// cases don't: stash/pop recovery, no-op detection, and the stale-response
// sequence guard. The rest of the ~80 message cases mirror `merge` and aren't
// worth duplicating.
describe('MainPanel orchestration logic', () => {
  it('fastForward (checkout path) stashes, checks out, ff-merges, then pops', async () => {
    H.git.stashTop.mockResolvedValueOnce(null).mockResolvedValueOnce('s1');
    await dispatch({ type: 'fastForward', payload: { local: 'main', remote: 'origin/main', localChanges: 'stash' } });
    expect(H.git.stashSave).toHaveBeenCalled();
    expect(H.git.checkout).toHaveBeenCalledWith('main', {});
    expect(H.git.merge).toHaveBeenCalledWith('refs/remotes/origin/main', { ffOnly: true });
    expect(H.git.stashPop).toHaveBeenCalledWith(0);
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
    const pOldStats = dispatch({ type: 'getStats', payload: { requestId: 's1' } });

    await dispatch({ type: 'switchRepo', payload: { path: '/repo-b' } });
    await dispatch({ type: 'getReflog', payload: { requestId: 'r2' } });
    await dispatch({ type: 'getStats', payload: { requestId: 's2' } });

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

  it('a refresh asked to reveal HEAD while another runs passes the request on to the queued one', async () => {
    await dispatch({ type: 'getLog', payload: {} });
    let resolveFirst!: (v: unknown) => void;
    H.git.log
      .mockImplementationOnce(() => new Promise(r => { resolveFirst = r as (v: unknown) => void; }))
      .mockResolvedValue([commit('aaaaaaa1')]);
    const panel = MainPanel.currentPanel as unknown as { refreshAll(scope?: string, options?: { revealHead?: boolean }): Promise<void> };
    const first = panel.refreshAll();
    let queuedSettled = false;
    const queuedCall = panel.refreshAll('full', { revealHead: true }).then(() => { queuedSettled = true; }); // queued behind the first
    await Promise.resolve();
    expect(queuedSettled).toBe(false);
    resolveFirst([commit('aaaaaaa1')]);
    await first;
    // The queued caller settles once its own pass has posted, so a reveal
    // after a repo switch lands on the new graph.
    await queuedCall;
    expect(postedOfType('fullRefresh')).toHaveLength(2);
    const [ran, queued] = postedOfType('fullRefresh').map(m => (m.payload as { revealHead?: boolean }).revealHead);
    expect(ran).toBeUndefined();
    expect(queued).toBe(true);
  });

  it('refreshAll applies the saved filter before the first getLog so it does not flash the full unfiltered graph', async () => {
    Object.assign(MainPanel as unknown as Record<string, unknown>, { savedRemoteFilter: ['origin'], savedBranchFilter: ['main'] });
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
    Object.assign(MainPanel as unknown as Record<string, unknown>, { savedRemoteFilter: ['origin'], savedBranchFilter: ['main'] });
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
  const panel = () => MainPanel.currentPanel as unknown as { refreshAll(): Promise<void>; currentBranchFilter?: string[] };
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
    expect(panel().currentBranchFilter).toEqual(['main']);

    H.git.existingRefs.mockResolvedValueOnce([]);
    await panel().refreshAll();
    expect((H.git.log.mock.calls.at(-1)![0] as { branches?: string[] }).branches).toBeUndefined();
    expect((postedOfType('fullRefresh').at(-1)!.payload as { logData: { branches?: string[] } }).logData.branches).toEqual([]);
    expect(panel().currentBranchFilter).toBeUndefined();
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
    // Let the panel's own first read (once the webview is ready) land before counting.
    await dispatch({ type: 'webviewReady' });
    await vi.waitFor(() => expect(H.git.getRemoteWebSourceUrl).toHaveBeenCalled());
    H.git.getRemoteWebSourceUrl.mockClear();
    H.git.log.mockClear();
    H.watcherOnChange!('refs');
    // The refresh runs first; then the config mtime (a real fs.stat) is compared.
    await vi.waitFor(() => expect(H.git.log).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 50));
    expect(H.git.getRemoteWebSourceUrl).not.toHaveBeenCalled();
  });

  it('reads the new repo\'s commit link rules on a repo switch', async () => {
    await dispatch({ type: 'webviewReady' });
    H.repos = [{ path: '/repo', name: 'repo', type: 'root' }, { path: '/other', name: 'other', type: 'root' }];
    await dispatch({ type: 'getRepoList', payload: { rescan: true } });
    await vi.waitFor(() => expect(H.git.getRemoteWebSourceUrl).toHaveBeenCalled());
    H.git.getRemoteWebSourceUrl.mockClear();
    await dispatch({ type: 'switchRepo', payload: { path: '/other' } });
    // Behind a real fs.stat of the git config.
    await vi.waitFor(() => expect(H.git.getRemoteWebSourceUrl).toHaveBeenCalledWith('origin'));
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
    expect(postedOfType('logData').at(-1)!.payload!.pinnedHash).toBe(STASH);
  });

  it('fetches a pinned slice and posts logData with pinnedHash and those commits', async () => {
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
    expect(data.payload!.pinnedHash).toBe('fullhash1');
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
    expect(data.payload!.pinnedHash).toBe('abcdef1234567890abcdef1234567890abcdef12');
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

  it('a normal getLog posts no pinnedHash so the webview clears the pin', async () => {
    H.git.log.mockResolvedValue([commit('aaaaaaa1')]);

    await dispatch({ type: 'getLog', payload: {} });

    const data = postedOfType('logData').at(-1)!;
    expect('pinnedHash' in data.payload!).toBe(false);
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
    let answerOld!: (url: string) => void;
    H.git.getRemoteWebSourceUrl.mockImplementationOnce(() => new Promise<string>(r => { answerOld = r; }));
    await dispatch({ type: 'webviewReady' });
    await vi.waitFor(() => expect(answerOld).toBeDefined());

    await MainPanel.currentPanel!.switchRepo('/other');
    await vi.waitFor(() => expect(postedOfType('setCommitLinkRules').length).toBeGreaterThan(0));
    answerOld('git@github.com:old/repo.git');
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
