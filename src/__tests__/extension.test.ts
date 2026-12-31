import { describe, it, expect, vi, beforeEach } from 'vitest';

// extension.ts is the activation entry point — heavily vscode-bound. We can't
// run the real extension host, but we can verify the wiring: which commands and
// tree views get registered, the no-workspace fallback, and the pure git-path
// resolver. Everything it imports is stubbed so activate() runs to completion.
const H = vi.hoisted(() => ({
  registeredCommands: [] as string[],
  commandHandlers: {} as Record<string, (...args: unknown[]) => unknown>,
  treeViewsCreated: [] as string[],
  workspaceFolders: undefined as Array<{ uri: { fsPath: string } }> | undefined,
  gitPathConfig: null as string | string[] | null,
  gitAvailable: true,
  prefetches: 0,
  serializer: null as null | { deserializeWebviewPanel(panel: unknown, state: unknown): Promise<void> },
  watcherOnChange: null as null | (() => void),
  sidebarRefreshes: 0,
  watcherSuppressed: 0,
  onFoldersChanged: null as null | ((e: { added: unknown[]; removed: Array<{ uri: { fsPath: string } }> }) => void),
}));

vi.mock('vscode', () => ({
  workspace: {
    getConfiguration: (section?: string) => ({
      get: (key: string, def?: unknown) => {
        if (section === 'git' && key === 'path') return H.gitPathConfig;
        return def;
      },
    }),
    get workspaceFolders() { return H.workspaceFolders; },
    onDidChangeWorkspaceFolders: (cb: NonNullable<typeof H.onFoldersChanged>) => { H.onFoldersChanged = cb; return { dispose() {} }; },
    onDidChangeConfiguration: () => ({ dispose() {} }),
  },
  window: {
    createOutputChannel: () => ({ warn: vi.fn(), dispose() {} }),
    createTreeView: (id: string) => { H.treeViewsCreated.push(id); return { description: '', visible: true, onDidChangeVisibility: () => ({ dispose() {} }), dispose() {} }; },
    showWarningMessage: vi.fn(),
    showInformationMessage: vi.fn(async () => undefined),
    showErrorMessage: vi.fn(),
    onDidChangeActiveTextEditor: () => ({ dispose() {} }),
    activeTextEditor: undefined,
    registerWebviewPanelSerializer: (_type: string, s: NonNullable<typeof H.serializer>) => { H.serializer = s; return { dispose() {} }; },
  },
  commands: {
    registerCommand: (id: string, cb: (...args: unknown[]) => unknown) => { H.registeredCommands.push(id); H.commandHandlers[id] = cb; return { dispose() {} }; },
    executeCommand: vi.fn(),
  },
  env: { openExternal: vi.fn() },
  extensions: { getExtension: () => undefined },
  l10n: { t: (s: string) => s },
  Uri: { joinPath: () => ({}), file: (p: string) => ({ fsPath: p, with: (c: object) => ({ fsPath: p, ...c }) }), parse: () => ({}) },
  ViewColumn: { One: 1 },
}));

vi.mock('fs', () => ({ existsSync: vi.fn(() => true) }));
vi.mock('../git/git-binary', () => ({ setGitBinaryPath: vi.fn(), isGitAvailable: vi.fn(async () => H.gitAvailable) }));
vi.mock('../panels/MainPanel', () => ({
  MainPanel: class {
    static currentPanel: unknown = undefined;
    static setExtraEnv = vi.fn();
    static setAvatarCacheDir = vi.fn();
    static setGlobalState = vi.fn();
    static createOrShow = vi.fn();
    static refreshShowing = vi.fn(async () => {});
    static showModalWithPanel = vi.fn();
    static revealInGraph = vi.fn();
    static panelViewType = 'gitGraphPlus';
    static revive = vi.fn();
    static onSidebarRefresh: unknown = null;
    static onRefsUnread: unknown = null;
    static onRepoChange: unknown = null;
  },
}));
vi.mock('../git/git-service', () => ({ GitService: class { setExtraEnv() {} setDefaultTimeout() {} setAuthRetryHandler() {} invalidateReads() {} get rootPath() { return '/repo'; } } }));
vi.mock('../services/file-watcher', () => ({ FileWatcher: class { enabled = true; constructor(_repo: string, onChange: () => void) { H.watcherOnChange = onChange; } suppress() { H.watcherSuppressed++; } dispose() {} } }));
vi.mock('../views/branches-view', () => ({ BranchesViewProvider: class { refresh() { H.sidebarRefreshes++; return Promise.resolve(); } dispose() {} setGitService() {} prefetch() { H.prefetches++; return Promise.resolve(); } getCurrentItem() { return null; } } }));
vi.mock('../views/remotes-view', () => ({ RemotesViewProvider: class { refresh() {} dispose() {} setGitService() {} prefetch() { return Promise.resolve(); } } }));
vi.mock('../views/tags-view', () => ({ TagsViewProvider: class { refresh() {} dispose() {} setGitService() {} prefetch() { return Promise.resolve(); } } }));
vi.mock('../views/stashes-view', () => ({ StashesViewProvider: class { refresh() {} dispose() {} setGitService() {} prefetch() { return Promise.resolve(); } } }));
vi.mock('../views/worktrees-view', () => ({ WorktreesViewProvider: class { refresh() {} dispose() {} setGitService() {} prefetch() { return Promise.resolve(); } } }));
vi.mock('../views/status-bar', () => ({ StatusBarManager: class { dispose() {} } }));
vi.mock('../services/repo-discovery', () => ({ RepoDiscoveryService: { discoverRepos: vi.fn(async () => []), clearCache: vi.fn() } }));

import { activate, resolveConfiguredGitPath, isInsideGitCheckout } from '../extension';
import { existsSync } from 'fs';
import * as vscode from 'vscode';
import * as nodePath from 'path';

function makeContext() {
  return { subscriptions: [] as Array<{ dispose(): void }>, extensionUri: {} } as unknown as import('vscode').ExtensionContext;
}

beforeEach(() => {
  H.registeredCommands = [];
  H.commandHandlers = {};
  H.treeViewsCreated = [];
  H.workspaceFolders = undefined;
  H.gitPathConfig = null;
  H.gitAvailable = true;
  H.serializer = null;
  vi.mocked(existsSync).mockReturnValue(true);
  vi.mocked(vscode.window.showWarningMessage).mockReset();
});

describe('resolveConfiguredGitPath', () => {
  it('returns undefined when nothing is configured', () => {
    H.gitPathConfig = null;
    expect(resolveConfiguredGitPath()).toBeUndefined();
  });

  it('returns a single configured path when it exists', () => {
    H.gitPathConfig = '/usr/local/bin/git';
    vi.mocked(existsSync).mockReturnValue(true);
    expect(resolveConfiguredGitPath()).toBe('/usr/local/bin/git');
  });

  it('returns the first existing candidate from an array', () => {
    H.gitPathConfig = ['/missing/git', '/real/git'];
    vi.mocked(existsSync).mockImplementation((p) => p === '/real/git');
    expect(resolveConfiguredGitPath()).toBe('/real/git');
  });

  it('returns undefined when no configured candidate exists', () => {
    H.gitPathConfig = ['/a/git', '/b/git'];
    vi.mocked(existsSync).mockReturnValue(false);
    expect(resolveConfiguredGitPath()).toBeUndefined();
  });
});

describe('activate', () => {
  it('with no workspace folder, registers only the open fallbacks and no tree views', () => {
    H.workspaceFolders = undefined;
    const ctx = makeContext();
    activate(ctx);
    expect(H.registeredCommands).toContain('git-graph-plus.open');
    expect(H.registeredCommands).toContain('gitGraphPlus.open');
    expect(H.treeViewsCreated).toEqual([]);
    expect(ctx.subscriptions.length).toBeGreaterThan(0);
  });

  it('with a workspace folder, registers the full command set and all five tree views', () => {
    H.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
    const ctx = makeContext();
    expect(() => activate(ctx)).not.toThrow();

    for (const id of ['gitGraphPlus.open', 'gitGraphPlus.refresh', 'gitGraphPlus.fetch', 'gitGraphPlus.pull', 'gitGraphPlus.push', 'gitGraphPlus.createBranch']) {
      expect(H.registeredCommands).toContain(id);
    }
    expect(H.registeredCommands.length).toBeGreaterThan(15);
    expect(H.treeViewsCreated).toEqual([
      'gitGraphPlus.branches',
      'gitGraphPlus.remotes',
      'gitGraphPlus.tags',
      'gitGraphPlus.stashes',
      'gitGraphPlus.worktrees',
    ]);
  });
});

describe('git not found', () => {
  const flush = () => new Promise(r => setTimeout(r, 0));
  const warnedGitMissing = () => vi.mocked(vscode.window.showWarningMessage).mock.calls.some(c => c[0] === 'gitNotFound');

  it('warns on activation in a git checkout when git cannot be run', async () => {
    H.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
    H.gitAvailable = false;
    activate(makeContext());
    await flush();
    expect(warnedGitMissing()).toBe(true);
  });

  it('stays quiet on activation outside a git checkout', async () => {
    H.workspaceFolders = [{ uri: { fsPath: '/notes' } }];
    H.gitAvailable = false;
    vi.mocked(existsSync).mockReturnValue(false);
    activate(makeContext());
    await flush();
    expect(warnedGitMissing()).toBe(false);
  });

  it('reads the sidebar up front only in a git checkout', () => {
    H.workspaceFolders = [{ uri: { fsPath: '/notes' } }];
    vi.mocked(existsSync).mockReturnValue(false);
    H.prefetches = 0;
    activate(makeContext());
    expect(H.prefetches).toBe(0);

    H.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
    vi.mocked(existsSync).mockReturnValue(true);
    activate(makeContext());
    expect(H.prefetches).toBe(1);
  });

  it('stays quiet when git is available', async () => {
    H.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
    activate(makeContext());
    await flush();
    expect(warnedGitMissing()).toBe(false);
  });

  it('open explains instead of opening the graph when git is missing', async () => {
    H.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
    activate(makeContext());
    const { MainPanel } = await import('../panels/MainPanel');
    vi.mocked(MainPanel.createOrShow).mockClear();
    H.gitAvailable = false;

    await H.commandHandlers['gitGraphPlus.open']();

    expect(MainPanel.createOrShow).not.toHaveBeenCalled();
    expect(warnedGitMissing()).toBe(true);
  });

  it('the buttons open the download page and the git.path setting', async () => {
    H.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
    activate(makeContext());
    H.gitAvailable = false;
    vi.mocked(vscode.window.showWarningMessage).mockResolvedValueOnce('downloadGit' as never);
    await H.commandHandlers['gitGraphPlus.open']();
    await flush();
    expect(vscode.env.openExternal).toHaveBeenCalled();

    vi.mocked(vscode.window.showWarningMessage).mockResolvedValueOnce('openGitPathSetting' as never);
    await H.commandHandlers['gitGraphPlus.open']();
    await flush();
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('workbench.action.openSettings', 'git.path');
  });
});

describe('isInsideGitCheckout', () => {
  it('finds .git in the folder or an ancestor', () => {
    const root = nodePath.resolve('/work/repo');
    vi.mocked(existsSync).mockImplementation(p => p === nodePath.join(root, '.git'));
    expect(isInsideGitCheckout(root)).toBe(true);
    expect(isInsideGitCheckout(nodePath.join(root, 'src', 'deep'))).toBe(true);
    expect(isInsideGitCheckout(nodePath.resolve('/work/other'))).toBe(false);
  });
});

describe('graph tab restore (webview panel serializer)', () => {
  it('revives a restored graph tab on the active repo', async () => {
    H.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
    activate(makeContext());
    const panel = { dispose: vi.fn() };
    await H.serializer!.deserializeWebviewPanel(panel, undefined);
    const { MainPanel } = await import('../panels/MainPanel');
    expect(MainPanel.revive).toHaveBeenCalledWith(panel, expect.anything(), '/repo');
    expect(panel.dispose).not.toHaveBeenCalled();
  });

  it('does not wait for the built-in git extension, which starts late, when git is there', async () => {
    H.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
    const { extensions } = await import('vscode');
    let start = () => {};
    const starting = new Promise<never>((_, reject) => { start = () => reject(new Error('off')); });
    const get = vi.spyOn(extensions, 'getExtension').mockReturnValue({ isActive: false, activate: () => starting } as never);
    try {
      activate(makeContext());
      const { MainPanel } = await import('../panels/MainPanel');
      vi.mocked(MainPanel.revive).mockClear();
      const restore = () => H.serializer!.deserializeWebviewPanel({ dispose: vi.fn() }, undefined);
      await restore();
      expect(MainPanel.revive).toHaveBeenCalledTimes(1);

      // Without one it may know where git is.
      H.gitAvailable = false;
      const waiting = restore();
      await new Promise(resolve => setTimeout(resolve, 0));
      H.gitAvailable = true;
      expect(MainPanel.revive).toHaveBeenCalledTimes(1);
      start();
      await waiting;
      expect(MainPanel.revive).toHaveBeenCalledTimes(2);
    } finally {
      H.gitAvailable = true;
      start();
      get.mockRestore();
    }
  });

  it('searches every workspace folder and restores on the repo found', async () => {
    H.workspaceFolders = [{ uri: { fsPath: '/notes' } }, { uri: { fsPath: '/code' } }];
    const { RepoDiscoveryService } = await import('../services/repo-discovery');
    vi.mocked(RepoDiscoveryService.discoverRepos).mockResolvedValueOnce([{ path: '/code', name: 'code', type: 'root' }]);
    activate(makeContext());
    expect(RepoDiscoveryService.discoverRepos).toHaveBeenLastCalledWith(['/notes', '/code']);
    const panel = { dispose: vi.fn() };
    await H.serializer!.deserializeWebviewPanel(panel, undefined);
    const { MainPanel } = await import('../panels/MainPanel');
    expect(MainPanel.revive).toHaveBeenLastCalledWith(panel, expect.anything(), '/code');
  });

  it('leaves a repo whose workspace folder was removed for one the workspace still has', async () => {
    H.workspaceFolders = [{ uri: { fsPath: '/a' } }, { uri: { fsPath: '/b' } }];
    const { RepoDiscoveryService } = await import('../services/repo-discovery');
    vi.mocked(RepoDiscoveryService.discoverRepos).mockResolvedValueOnce([{ path: '/a', name: 'a', type: 'root' }]);
    activate(makeContext());
    const { MainPanel } = await import('../panels/MainPanel');
    const panel = { dispose: vi.fn() };
    await H.serializer!.deserializeWebviewPanel(panel, undefined);
    expect(MainPanel.revive).toHaveBeenLastCalledWith(panel, expect.anything(), '/a');

    H.workspaceFolders = [{ uri: { fsPath: '/b' } }];
    vi.mocked(RepoDiscoveryService.discoverRepos).mockResolvedValueOnce([{ path: '/b', name: 'b', type: 'root' }]);
    H.onFoldersChanged!({ added: [], removed: [{ uri: { fsPath: '/a' } }] });
    await vi.waitFor(async () => {
      await H.serializer!.deserializeWebviewPanel(panel, undefined);
      expect(MainPanel.revive).toHaveBeenLastCalledWith(panel, expect.anything(), '/b');
    });
  });

  it("leaves a ref change to the graph panel open on the same repo, which hands the sidebar the refs it reads", async () => {
    vi.useFakeTimers();
    try {
      H.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
      activate(makeContext());
      const { MainPanel } = await import('../panels/MainPanel');
      const refreshesAfterOpen = H.sidebarRefreshes;

      (MainPanel as unknown as { currentPanel: unknown }).currentPanel = { repoPath: '/repo' };
      H.watcherOnChange!();
      await vi.advanceTimersByTimeAsync(2000);
      expect(H.sidebarRefreshes).toBe(refreshesAfterOpen);

      (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;
      H.watcherOnChange!();
      await vi.advanceTimersByTimeAsync(2000);
      expect(H.sidebarRefreshes).toBe(refreshesAfterOpen + 1);

      // The graph leaves them unread for now, in this repository.
      MainPanel.onRefsUnread!('/other');
      MainPanel.onRefsUnread!('/repo');
      await vi.advanceTimersByTimeAsync(2000);
      expect(H.sidebarRefreshes).toBe(refreshesAfterOpen + 2);

      // A command of the sidebar refreshes it itself.
      const { watcherSuppressed } = H;
      H.commandHandlers['gitGraphPlus.refresh']();
      expect(H.watcherSuppressed).toBe(watcherSuppressed + 1);
      await vi.advanceTimersByTimeAsync(2000);
      expect(H.sidebarRefreshes).toBe(refreshesAfterOpen + 3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes a restored graph tab when git is missing', async () => {
    H.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
    H.gitAvailable = false;
    activate(makeContext());
    const panel = { dispose: vi.fn() };
    await H.serializer!.deserializeWebviewPanel(panel, undefined);
    expect(panel.dispose).toHaveBeenCalled();
  });

  it('closes a restored graph tab when no folder is open', async () => {
    H.workspaceFolders = undefined;
    activate(makeContext());
    const panel = { dispose: vi.fn() };
    await H.serializer!.deserializeWebviewPanel(panel, undefined);
    expect(panel.dispose).toHaveBeenCalled();
  });
});
