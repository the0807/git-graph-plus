import * as vscode from 'vscode';
import * as path from 'path';
import { existsSync } from 'fs';
import { setHostActions } from './host/host-actions';
import { vscodeHostActions } from './host/vscode-host-actions';
import { setGitBinaryPath, isGitAvailable } from './git/git-binary';
import { MainPanel } from './panels/MainPanel';
import { FileWatcher } from './services/file-watcher';
import { StatusBarManager } from './views/status-bar';
import { Sidebar } from './views/sidebar';
import { registerSidebarCommands } from './views/sidebar-commands';
import { RepoDiscoveryService } from './services/repo-discovery';
import { followScmSelection } from './git/scm-selection';
import { getBuiltinGitApi } from './services/vscode-git-bridge';
import { createGitService, setBuiltinGitEnv } from './services/git-service-factory';
import { pathBelow, samePath } from './utils/path';
import { canonicalFsPath } from './utils/fs-path';
import { readTimeoutMs, readAutoRefresh } from './utils/config';
import { initL10n, t } from './utils/l10n';
import { runInBackground } from './utils/background';
import { logWarning, setLogSink } from './utils/log';

/** The open-graph command. `git-graph-plus.open` was registered from v0.3.10
 *  without being declared in package.json; it stays so a keybinding someone
 *  made with it keeps working. */
const OPEN_COMMANDS = ['gitGraphPlus.open', 'git-graph-plus.open'] as const;

/**
 * Resolve the `git.path` setting to an existing executable. The setting may be
 * a single path or an array of candidates (VS Code uses the first that exists).
 * Returns undefined when nothing is configured or none of the candidates exist.
 */
export function resolveConfiguredGitPath(): string | undefined {
  const cfg = vscode.workspace.getConfiguration('git').get<string | string[] | null>('path');
  const candidates = Array.isArray(cfg) ? cfg : cfg ? [cfg] : [];
  for (const c of candidates) {
    if (c && existsSync(c)) return c;
  }
  return undefined;
}

const GIT_DOWNLOAD_URL = 'https://git-scm.com/downloads';

/**
 * Tells the user git could not be run, with buttons to download it or to set
 * `git.path` (for installs that are not on PATH).
 */
export async function showGitNotFound(): Promise<void> {
  const download = t('downloadGit');
  const settings = t('openGitPathSetting');
  const choice = await vscode.window.showWarningMessage(t('gitNotFound'), download, settings);
  if (choice === download) {
    void vscode.env.openExternal(vscode.Uri.parse(GIT_DOWNLOAD_URL));
  } else if (choice === settings) {
    void vscode.commands.executeCommand('workbench.action.openSettings', 'git.path');
  }
}

/** Whether `dir` or one of its ancestors holds a `.git` entry (dir or file). */
export function isInsideGitCheckout(dir: string): boolean {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (existsSync(path.join(d, '.git'))) return true;
    if (path.dirname(d) === d) return false;
  }
}

export function activate(context: vscode.ExtensionContext) {
  setHostActions(vscodeHostActions);
  initL10n(context.extensionPath);
  // Diagnostic log (logWarning) shown as "Git Graph+" in the Output panel.
  const logChannel = vscode.window.createOutputChannel('Git Graph+', { log: true });
  context.subscriptions.push(logChannel, { dispose: () => setLogSink(null) });
  setLogSink(message => logChannel.warn(message));
  // Status bar is always visible regardless of workspace state
  const statusBar = new StatusBarManager();
  context.subscriptions.push(statusBar);

  // Persistent avatar cache lives under globalStorage so every window reuses
  // the same avatars instead of re-fetching from gravatar.com (issue #38).
  MainPanel.setAvatarCacheDir(vscode.Uri.joinPath(context.globalStorageUri, 'avatars').fsPath);
  MainPanel.setGlobalState(context.globalState);

  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  if (!workspaceFolder) {
    const warnNoWorkspace = () => vscode.window.showWarningMessage(t('noWorkspaceFolder'));
    context.subscriptions.push(
      ...OPEN_COMMANDS.map(id => vscode.commands.registerCommand(id, warnNoWorkspace)),
    );
    // A graph tab restored from a previous session has nothing to show.
    context.subscriptions.push(
      vscode.window.registerWebviewPanelSerializer(MainPanel.panelViewType, {
        async deserializeWebviewPanel(panel: vscode.WebviewPanel) { panel.dispose(); },
      }),
    );
    // VS Code does not re-run activate() when the user opens a folder later
    // (e.g. starts from an empty window and uses File → Open Folder). The
    // extension would silently stay in no-workspace mode forever. When a
    // folder appears, prompt to reload so a fresh activate runs against the
    // new workspace.
    context.subscriptions.push(
      vscode.workspace.onDidChangeWorkspaceFolders(async (e) => {
        if (e.added.length === 0) return;
        const reload = await vscode.window.showInformationMessage(
          t('reloadForNewFolder'),
          t('reload'),
        );
        if (reload) {
          await vscode.commands.executeCommand('workbench.action.reloadWindow');
        }
      }),
    );
    return;
  }

  let activeRepoPath = workspaceFolder.uri.fsPath;

  // Resolve the git executable so the extension works when git is not on PATH
  // (e.g. portable/MSYS2 installs configured via `git.path`). The configured
  // path takes precedence; otherwise we fall back to the path the built-in git
  // extension resolved (set below once its API is available), then to PATH. #18
  let apiGitPath: string | undefined;
  const applyGitPath = () => setGitBinaryPath(resolveConfiguredGitPath() ?? apiGitPath);
  applyGitPath();

  let activeGitService = createGitService(activeRepoPath);

  // The built-in git extension's API, or null without it. Its askpass env
  // makes authentication prompts work; its resolved path already honors
  // `git.path` and is the fallback when the user hasn't set a valid one.
  const builtinGitApi = getBuiltinGitApi();
  const gitPathResolved = builtinGitApi.then(api => {
    const git = api?.git;
    if (git?.env) {
      setBuiltinGitEnv(git.env);
      activeGitService.setExtraEnv(git.env);
      MainPanel.setExtraEnv(git.env);
    }
    if (typeof git?.path === 'string' && git.path) {
      apiGitPath = git.path;
      applyGitPath();
    }
  }).catch((err: unknown) => logWarning('adopting the built-in git extension\'s settings failed', err));

  // Every feature runs the git CLI, so say so up front when it can't be found
  // (once the built-in extension had its chance to supply a path). Only in a
  // git checkout: the extension activates in every workspace, and a folder that
  // isn't a repo doesn't need git. Opening the graph always checks (see open).
  const inGitCheckout = isInsideGitCheckout(activeRepoPath);
  if (inGitCheckout) {
    runInBackground(gitPathResolved.then(async () => {
      if (!(await isGitAvailable())) await showGitNotFound();
    }), 'git availability check');
  }

  // Re-resolve when the user changes `git.path` at runtime.
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('git.path')) applyGitPath();
      if (e.affectsConfiguration('gitGraphPlus.timeout')) activeGitService.setDefaultTimeout(readTimeoutMs());
      // The panel's watcher follows this setting live; the sidebar's must too,
      // or turning auto-refresh off (or back on) only reached it after a reload.
      if (e.affectsConfiguration('gitGraphPlus.autoRefresh')) {
        fileWatcher.enabled = readAutoRefresh();
      }
    }),
  );

  // --- Sidebar tree views ---
  const sidebar = new Sidebar(activeGitService, activeRepoPath);
  context.subscriptions.push(sidebar);
  // Outside a git checkout every view's read would fail (and log a warning
  // each); a repo discovery finds later refreshes the sidebar itself.
  if (inGitCheckout) sidebar.prefetch().catch((err) => { logWarning('sidebar prefetch failed', err); });

  // --- File Watcher ---
  // This watcher owns the sidebar; the graph panel runs its own FileWatcher
  // (with a smarter partial-refresh path). When the panel is open, calling
  // postRefresh() here just duplicated that panel watcher's graph refresh;
  // when it's closed there's no panel to refresh. So this only refreshes the
  // sidebar. (After a full refresh the panel hands the sidebar the refs it
  // read, through onSidebarRefresh, so no second set of git calls runs.)
  // The sidebar shows refs only, so it skips the working tree and index:
  // a save used to re-list branches, tags, remotes and stashes.
  // The graph panel open on the same repo refreshes on the same change, and
  // its full refresh hands the sidebar the refs it read: reading them here too
  // would run every ref read twice.
  const refreshSidebarUnlessPanelWill = (): void => {
    const panel = MainPanel.currentPanel;
    if (panel && samePath(panel.repoPath, activeRepoPath)) return;
    sidebar.scheduleRefresh();
  };
  const createFileWatcher = (repoPath: string): FileWatcher => {
    const watcher = new FileWatcher(repoPath, refreshSidebarUnlessPanelWill, { refsOnly: true });
    watcher.enabled = readAutoRefresh();
    return watcher;
  };
  let fileWatcher = createFileWatcher(activeRepoPath);
  context.subscriptions.push({ dispose: () => fileWatcher.dispose() });

  // Working-tree saves are already caught by FileWatcher's '**' watcher (it
  // classifies them as 'status' and refreshes both the sidebar and the panel,
  // debounced and gated on the autoRefresh setting). A separate
  // onDidSaveTextDocument handler here only duplicated that work — firing an
  // immediate, un-debounced full refresh on every save in any workspace repo,
  // even when autoRefresh was off — so it was removed.

  // --- Auto-detect Git Repo if root isn't one ---
  // Search every workspace folder, not just the first: in a multi-root
  // workspace whose first folder isn't a repo, the sidebar would stay empty.
  const workspaceFolderPaths = () => (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath);
  const repoDiscovered = RepoDiscoveryService.discoverRepos(workspaceFolderPaths()).then(repos => {
    if (repos.length > 0 && !repos.some(r => samePath(r.path, activeRepoPath))) {
      switchToRepo(canonicalFsPath(repos[0].path));
    }
  }).catch((err) => { logWarning('repo discovery failed', err); });

  // Restore the graph tab VS Code kept open across a window reload, once repo
  // discovery has settled which repo it should show.
  context.subscriptions.push(
    vscode.window.registerWebviewPanelSerializer(MainPanel.panelViewType, {
      async deserializeWebviewPanel(panel: vscode.WebviewPanel) {
        await repoDiscovered;
        // Only without git on hand: after a reload the built-in extension takes
        // seconds to start. Its env reaches the panel once it has.
        if (!(await isGitAvailable())) {
          await gitPathResolved;
          if (!(await isGitAvailable())) { panel.dispose(); return; }
        }
        MainPanel.revive(panel, context.extensionUri, activeRepoPath);
      },
    }),
  );

  // When workspace folders change (multi-root add/remove), re-discover repos
  // so the repo dropdown in the panel reflects reality. The panel-side
  // discovery cache is invalidated by the forced scan.
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(e => {
      RepoDiscoveryService.clearCache();
      runInBackground(followWorkspaceFolders(e.removed.map(f => f.uri.fsPath)), 'repo discovery');
    }),
  );

  /** After a folder change: leave a repo inside a removed folder for the
   *  first one the workspace still has, then rescan the panel's list. */
  async function followWorkspaceFolders(removed: string[]): Promise<void> {
    if (removed.some(f => pathBelow(activeRepoPath, f) !== null)) {
      const repos = await RepoDiscoveryService.discoverRepos(workspaceFolderPaths());
      if (repos.length > 0) switchToRepo(canonicalFsPath(repos[0].path));
    }
    await Promise.all([MainPanel.currentPanel?.repos.send(true), sidebar.refresh()]);
  }

  /** Make `repoPath` the repo the sidebar and its file watcher follow. */
  function setActiveRepo(repoPath: string) {
    activeRepoPath = repoPath;
    activeGitService = createGitService(repoPath);
    sidebar.setRepo(activeGitService, repoPath);
    // The sidebar-only watcher (see above).
    fileWatcher.dispose();
    fileWatcher = createFileWatcher(repoPath);
  }

  function switchToRepo(newPath: string) {
    if (samePath(newPath, activeRepoPath)) { return; }
    setActiveRepo(newPath);
    // If the webview panel is open, sync it to the new repo as well.
    // MainPanel.switchRepo() will call onRepoChange → switchToRepo again,
    // but the samePath guard above prevents an infinite loop.
    runInBackground(MainPanel.currentPanel?.switchRepo(newPath), 'repo switch');
  }

  MainPanel.onSidebarRefresh = sidebar.showPanelData;
  MainPanel.onRefsUnread = repoPath => { if (samePath(repoPath, activeRepoPath)) sidebar.scheduleRefresh(); };
  MainPanel.onRepoChange = switchToRepo;

  /** Open the graph, for the repo of the Source Control view it ran from if any. */
  async function openGraph(sourceControl?: vscode.SourceControl): Promise<void> {
    // Without git the graph can only show errors; explain instead.
    if (!(await isGitAvailable())) { void showGitNotFound(); return; }
    if (sourceControl?.rootUri) { switchToRepo(sourceControl.rootUri.fsPath); }
    MainPanel.createOrShow(context.extensionUri, activeRepoPath);
  }

  // Follow the repo selected in Source Control and the active editor's repo.
  // Without the built-in git extension there is no selection to follow.
  runInBackground(builtinGitApi.then(gitApi => {
    if (!gitApi) return;
    context.subscriptions.push(followScmSelection(gitApi, switchToRepo));
    context.subscriptions.push(
      vscode.window.onDidChangeActiveTextEditor(editor => {
        if (!editor) { return; }
        const repo = gitApi.getRepository(editor.document.uri);
        if (repo?.rootUri) { switchToRepo(repo.rootUri.fsPath); }
      })
    );
  }), 'following the Source Control selection');

  context.subscriptions.push(
    ...OPEN_COMMANDS.map(id => vscode.commands.registerCommand(id, openGraph)),
    ...registerSidebarCommands({
      extensionUri: context.extensionUri,
      gitService: () => activeGitService,
      repoPath: () => activeRepoPath,
      refreshSidebar: () => {
        // The refs the command changed are read now, not again for the watcher.
        fileWatcher.suppress();
        refreshSidebarUnlessPanelWill();
      },
    }),
  );
}

export function deactivate() {
  MainPanel.onSidebarRefresh = null;
  MainPanel.onRefsUnread = null;
  MainPanel.onRepoChange = null;
}
