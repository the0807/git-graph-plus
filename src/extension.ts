import * as vscode from 'vscode';
import * as path from 'path';
import { existsSync } from 'fs';
import { setGitBinaryPath, isGitAvailable } from './git/git-binary';
import { MainPanel } from './panels/MainPanel';
import { GitService } from './git/git-service';
import { FileWatcher } from './services/file-watcher';
import { StatusBarManager } from './views/status-bar';
import { Sidebar } from './views/sidebar';
import { registerSidebarCommands } from './views/sidebar-commands';
import { RepoDiscoveryService } from './services/repo-discovery';
import { samePath } from './utils/path';
import { readTimeoutMs, readAutoRefresh } from './utils/config';
import { initL10n, t } from './utils/l10n';
import { runInBackground } from './utils/background';
import { logWarning, setLogSink } from './utils/log';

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
      vscode.commands.registerCommand('git-graph-plus.open', warnNoWorkspace),
      vscode.commands.registerCommand('gitGraphPlus.open', warnNoWorkspace),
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
          vscode.commands.executeCommand('workbench.action.reloadWindow');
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

  // The built-in git extension's environment (askpass, so authentication
  // prompts work), once its API is available.
  let gitEnv: Record<string, string> | undefined;
  const createGitService = (repoPath: string): GitService => {
    const service = new GitService(repoPath);
    service.setDefaultTimeout(readTimeoutMs());
    if (gitEnv) service.setExtraEnv(gitEnv);
    return service;
  };
  let activeGitService = createGitService(activeRepoPath);

  // Inject VS Code's built-in git extension askpass env so authentication prompts work
  const builtinGit = vscode.extensions.getExtension('vscode.git');
  let gitPathResolved: Promise<unknown> = Promise.resolve();
  if (builtinGit) {
    const waitForGit = builtinGit.isActive ? Promise.resolve(builtinGit.exports) : Promise.resolve(builtinGit.activate());
    gitPathResolved = waitForGit.then((ext: { getAPI(version: number): { git: { env?: Record<string, string>; path?: string } } }) => {
      try {
        const git = ext.getAPI(1)?.git;
        if (git?.env) {
          gitEnv = git.env;
          activeGitService.setExtraEnv(git.env);
          MainPanel.setExtraEnv(git.env);
        }
        // The built-in extension's resolved path already honors `git.path`; adopt
        // it as the fallback for when the user hasn't set a valid `git.path`.
        if (typeof git?.path === 'string' && git.path) {
          apiGitPath = git.path;
          applyGitPath();
        }
      } catch { /* built-in git extension API unavailable */ }
    // The built-in git extension is disabled or failed to activate: keep our
    // own git.path resolution and the default environment.
    }).catch(() => {});
  }

  // Every feature runs the git CLI, so say so up front when it can't be found
  // (once the built-in extension had its chance to supply a path). Only in a
  // git checkout: the extension activates in every workspace, and a folder that
  // isn't a repo doesn't need git. Opening the graph always checks (see open).
  if (isInsideGitCheckout(activeRepoPath)) {
    void gitPathResolved.then(async () => {
      if (!(await isGitAvailable())) void showGitNotFound();
    });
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
  sidebar.prefetch().catch((err) => { logWarning('sidebar prefetch failed', err); });

  // --- File Watcher ---
  // This watcher owns the sidebar; the graph panel runs its own FileWatcher
  // (with a smarter partial-refresh path). When the panel is open, calling
  // postRefresh() here just duplicated that panel watcher's graph refresh;
  // when it's closed there's no panel to refresh. So this only refreshes the
  // sidebar. (The sidebar refresh shares one debounce timer with the panel
  // watcher's onSidebarRefresh, so they coalesce rather than double up.)
  // The sidebar shows refs only, so it skips the working tree and index:
  // a save used to re-list branches, tags, remotes and stashes.
  const createFileWatcher = (repoPath: string): FileWatcher => {
    const watcher = new FileWatcher(repoPath, sidebar.scheduleRefresh, { refsOnly: true });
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
  const folderPaths = (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath);
  const repoDiscovered = RepoDiscoveryService.discoverRepos(folderPaths).then(repos => {
    if (repos.length > 0 && !repos.some(r => samePath(r.path, activeRepoPath))) {
      setActiveRepo(repos[0].path);
    }
  }).catch((err) => { logWarning('repo discovery failed', err); });

  // Restore the graph tab VS Code kept open across a window reload, once repo
  // discovery has settled which repo it should show.
  context.subscriptions.push(
    vscode.window.registerWebviewPanelSerializer(MainPanel.panelViewType, {
      async deserializeWebviewPanel(panel: vscode.WebviewPanel) {
        await repoDiscovered;
        await gitPathResolved;
        if (!(await isGitAvailable())) { panel.dispose(); return; }
        MainPanel.revive(panel, context.extensionUri, activeRepoPath);
      },
    }),
  );

  // When workspace folders change (multi-root add/remove), re-discover repos
  // so the repo dropdown in the panel reflects reality. The panel-side
  // discovery cache is invalidated by sendRepoList(true).
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      RepoDiscoveryService.clearCache();
      runInBackground(MainPanel.currentPanel?.sendRepoList(true), 'repo discovery');
      runInBackground(sidebar.refresh(), 'sidebar refresh');
    }),
  );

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
    sidebar.scheduleRefresh();
  }

  MainPanel.onSidebarRefresh = sidebar.scheduleRefresh;
  MainPanel.onRepoChange = switchToRepo;

  /** Open the graph, for the repo of the Source Control view it ran from if any. */
  async function openGraph(sourceControl?: vscode.SourceControl): Promise<void> {
    // Without git the graph can only show errors; explain instead.
    if (!(await isGitAvailable())) { void showGitNotFound(); return; }
    if (sourceControl?.rootUri) { switchToRepo(sourceControl.rootUri.fsPath); }
    MainPanel.createOrShow(context.extensionUri, activeRepoPath);
  }

  // Auto-switch sidebar when the active editor moves to a different repo
  if (builtinGit) {
    const waitForGitApi = builtinGit.isActive
      ? Promise.resolve(builtinGit.exports)
      : Promise.resolve(builtinGit.activate());
    waitForGitApi.then((ext: {
      getAPI(version: number): {
        repositories: { rootUri: vscode.Uri; ui: { selected: boolean; onDidChange: vscode.Event<void> } }[];
        onDidOpenRepository: vscode.Event<{ rootUri: vscode.Uri; ui: { selected: boolean; onDidChange: vscode.Event<void> } }>;
        getRepository(uri: vscode.Uri): { rootUri: vscode.Uri } | null;
      }
    }) => {
      try {
        const gitApi = ext.getAPI(1);

        function watchRepo(repo: { rootUri: vscode.Uri; ui: { selected: boolean; onDidChange: vscode.Event<void> } }) {
          context.subscriptions.push(
            repo.ui.onDidChange(() => {
              if (repo.ui.selected) { switchToRepo(repo.rootUri.fsPath); }
            })
          );
        }

        for (const repo of gitApi.repositories) { watchRepo(repo); }
        context.subscriptions.push(gitApi.onDidOpenRepository(watchRepo));

        context.subscriptions.push(
          vscode.window.onDidChangeActiveTextEditor(editor => {
            if (!editor) { return; }
            const repo = gitApi.getRepository(editor.document.uri);
            if (repo?.rootUri) { switchToRepo(repo.rootUri.fsPath); }
          })
        );
      } catch { /* git API unavailable */ }
    // Without the built-in git extension there is no SCM selection to follow.
    }).catch(() => {});
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('git-graph-plus.open', openGraph),
    vscode.commands.registerCommand('gitGraphPlus.open', openGraph),
    ...registerSidebarCommands({
      extensionUri: context.extensionUri,
      gitService: () => activeGitService,
      repoPath: () => activeRepoPath,
      refreshSidebar: sidebar.scheduleRefresh,
    }),
  );
}

export function deactivate() {
  MainPanel.onSidebarRefresh = null;
  MainPanel.onRepoChange = null;
}
