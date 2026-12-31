import { vi } from 'vitest';
import { localRepoHost } from '../../git/local-repo-host';
import type { BisectState } from '../../git/types';

// The fakes MainPanel's tests share: a vscode with a capturable WebviewPanel
// and a controllable GitService. Kept apart from MainPanel.helpers.ts, which
// imports MainPanel: the vi.mock factories import this module, and a module
// that imported MainPanel would be loading while its own mocks are built.

function makeH() {
  const git: Record<string, ReturnType<typeof vi.fn>> = {
    log: vi.fn(async () => []),
    logPinnedCommit: vi.fn(async () => []),
    logPosition: vi.fn(async (): Promise<number | null> => null),
    getSignatureStatuses: vi.fn(async (_h: string[]) => ({} as Record<string, string>)),
    searchByHash: vi.fn(async () => null),
    shortHash: vi.fn(async (h: string) => h.slice(0, 7)),
    branches: vi.fn(async () => []),
    head: vi.fn(async () => ({ detached: false, hash: '' })),
    tags: vi.fn(async () => []),
    remotes: vi.fn(async () => [{ name: 'origin' }]),
    tagsOnRemotes: vi.fn(async () => ({ compared: [] as string[], remotes: [] as Array<{ remote: string; tags: string[] | null }> })),
    preferredRemote: vi.fn(async () => null),
    stashList: vi.fn(async () => []),
    worktreeList: vi.fn(async () => []),
    bisectStatus: vi.fn(async () => null as BisectState | null),
    merge: vi.fn(async () => {}),
    rebase: vi.fn(async () => {}),
    deleteBranch: vi.fn(async () => {}),
    renameBranch: vi.fn(async () => {}),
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
    undo: vi.fn(async () => {}),
    abortOperation: vi.fn(async () => {}),
    getRemoteUrl: vi.fn(async () => ''),
    getRemoteWebSourceUrl: vi.fn(async () => ''),
    getReflog: vi.fn(async () => ({ entries: [], hasMore: false })),
    stats: vi.fn(async () => ({ byAuthor: [], byWeekdayHour: [] })),
    stashSave: vi.fn(async () => {}),
    stashTop: vi.fn(async () => null as string | null),
    existingRefs: vi.fn(async (refs: string[]) => refs),
    commitHashes: vi.fn(async (refs: string[]) => refs),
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
    uncommittedChanges: vi.fn(async () => ({ staged: 0, unstaged: 0, files: [] })),
    invalidateReads: vi.fn(),
    diffFiles: vi.fn(async () => []),
    diffCommits: vi.fn(async () => []),
    diffCommitToWorking: vi.fn(async () => []),
    ensureCommitGraph: vi.fn(async () => 'up-to-date'),
    fetch: vi.fn(async () => ({ keptTags: [] })),
  };
  return {
    git,
    messageHandler: null as null | ((m: unknown) => unknown),
    viewStateChanged: null as null | (() => void),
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
    extensionsListener: null as (() => void) | null,
  };
}

export const H = makeH();

export function vscodeMock() {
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
      visible: true,
      onDidChangeViewState: (cb: () => void) => { H.viewStateChanged = cb; return { dispose() {} }; },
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
      onDidChange: (cb: () => void) => { H.extensionsListener = cb; return { dispose() {} }; },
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
}

export async function gitServiceMock(actual: typeof import('../../git/git-service')) {
  return { ...actual, GitService: vi.fn(function () { return Object.create(H.git, { repoHost: { value: localRepoHost } }); }) };
}

export function fileWatcherMock() {
  return {
    FileWatcher: class {
      enabled = true;
      constructor(_repo: string, onChange: (what: string) => void) { H.watcherOnChange = onChange; }
      suppress() { H.watcherSuppress(); }
      dispose() {}
    },
  };
}

export function repoDiscoveryMock() {
  return { RepoDiscoveryService: { discoverRepos: vi.fn(async () => H.repos), clearCache: vi.fn() } };
}

// The real getBuiltinGitApi reads the vscode.git extension mocked above.
export function gitBridgeMock(actual: typeof import('../../services/vscode-git-bridge')) {
  return {
    ...actual,
    triggerVSCodeGitAuth: vi.fn(async () => false),
    watchBuiltinGitStatus: vi.fn(() => ({ dispose() {} })),
  };
}

export function fileIconThemeMock() {
  return {
    loadFileIconTheme: vi.fn(async () => ({ theme: { iconUris: { file: 'uri:file' } }, resourceRoot: '/icons' })),
    fileIconThemeRoots: () => ['/icons'],
  };
}
