import * as vscode from 'vscode';
import * as path from 'path';
import { existsSync } from 'fs';
import { setGitBinaryPath, isGitAvailable } from './git/git-binary';
import { MainPanel } from './panels/MainPanel';
import { GitService } from './git/git-service';
import { FileWatcher } from './services/file-watcher';
import { BranchesViewProvider } from './views/branches-view';
import { RemotesViewProvider } from './views/remotes-view';
import { TagsViewProvider } from './views/tags-view';
import { StashesViewProvider } from './views/stashes-view';
import { WorktreesViewProvider } from './views/worktrees-view';
import { StatusBarManager } from './views/status-bar';
import { RepoDiscoveryService } from './services/repo-discovery';
import { samePath } from './utils/path';
import { resolveDefaultWorktreePath } from './utils/worktree-path';
import { readTimeoutMs, readAutoRefresh } from './utils/config';
import { openRemoteInBrowser } from './utils/open-remote';
import { splitUpstreamRef } from './git/git-parser';
import { initL10n, t } from './utils/l10n';
import { openStashInMultiDiff } from './utils/stash-multi-diff';
import { errorMessageOf } from './utils/error-message';
import type { BranchInfo, RemoteInfo, StashEntry, TagInfo, WorktreeInfo } from './git/types';

// What a sidebar command receives: the clicked tree item, or undefined when it
// runs from the command palette. Only the field each command reads is typed.
type BranchArg = { branch?: BranchInfo } | undefined;
type TagArg = { tag?: TagInfo } | undefined;
type StashArg = { stash?: StashEntry } | undefined;
type RemoteArg = { remote?: RemoteInfo } | undefined;
type WorktreeArg = { worktree?: WorktreeInfo } | undefined;

/** `origin/feat/x` → remote `origin`, branch `feat/x`. Uses the remote the
 *  branch list resolved (remote names may contain '/'), else the first segment. */
function remoteBranchParts(branch: { name: string; remote?: string }): { remote: string; branch: string } {
  return splitUpstreamRef(branch.name, branch.remote ? [branch.remote] : []);
}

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
/** Report a failed sidebar operation the way the panel does. */
function showOpError(err: unknown): void {
  void vscode.window.showErrorMessage(errorMessageOf(err));
}

export function isInsideGitCheckout(dir: string): boolean {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (existsSync(path.join(d, '.git'))) return true;
    if (path.dirname(d) === d) return false;
  }
}

export function activate(context: vscode.ExtensionContext) {
  initL10n(context.extensionPath);
  // Status bar is always visible regardless of workspace state
  const statusBar = new StatusBarManager();
  context.subscriptions.push(statusBar);

  // Persistent avatar cache lives under globalStorage so every window reuses
  // the same avatars instead of re-fetching from gravatar.com (issue #38).
  MainPanel.setAvatarCacheDir(vscode.Uri.joinPath(context.globalStorageUri, 'avatars').fsPath);
  MainPanel.setGlobalState(context.globalState);

  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  if (!workspaceFolder) {
    context.subscriptions.push(
      vscode.commands.registerCommand('git-graph-plus.open', () => {
        vscode.window.showWarningMessage('Git Graph+: No workspace folder open.');
      }),
      vscode.commands.registerCommand('gitGraphPlus.open', () => {
        vscode.window.showWarningMessage('Git Graph+: No workspace folder open.');
      }),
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

  let activeGitService = new GitService(activeRepoPath);
  activeGitService.setDefaultTimeout(readTimeoutMs());

  // Inject VS Code's built-in git extension askpass env so authentication prompts work
  const builtinGit = vscode.extensions.getExtension('vscode.git');
  let gitPathResolved: Promise<unknown> = Promise.resolve();
  if (builtinGit) {
    const waitForGit = builtinGit.isActive ? Promise.resolve(builtinGit.exports) : Promise.resolve(builtinGit.activate());
    gitPathResolved = waitForGit.then((ext: { getAPI(version: number): { git: { env?: Record<string, string>; path?: string } } }) => {
      try {
        const git = ext.getAPI(1)?.git;
        if (git?.env) {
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

  // --- Tree View Providers ---
  const branchesProvider = new BranchesViewProvider(activeGitService);
  const remotesProvider = new RemotesViewProvider(activeGitService);
  const tagsProvider = new TagsViewProvider(activeGitService);
  const stashesProvider = new StashesViewProvider(activeGitService);
  const worktreesProvider = new WorktreesViewProvider(activeGitService);

  const branchesView = vscode.window.createTreeView('gitGraphPlus.branches', { treeDataProvider: branchesProvider });
  const remotesView = vscode.window.createTreeView('gitGraphPlus.remotes', { treeDataProvider: remotesProvider });
  const tagsView = vscode.window.createTreeView('gitGraphPlus.tags', { treeDataProvider: tagsProvider });
  const stashesView = vscode.window.createTreeView('gitGraphPlus.stashes', { treeDataProvider: stashesProvider });
  const worktreesView = vscode.window.createTreeView('gitGraphPlus.worktrees', { treeDataProvider: worktreesProvider });

  const initialRepoName = path.basename(activeRepoPath);
  branchesView.description = initialRepoName;
  remotesView.description = initialRepoName;
  tagsView.description = initialRepoName;
  stashesView.description = initialRepoName;
  worktreesView.description = initialRepoName;

  context.subscriptions.push(
    branchesProvider,
    remotesProvider,
    tagsProvider,
    stashesProvider,
    worktreesProvider,
    branchesView,
    remotesView,
    tagsView,
    stashesView,
    worktreesView,
  );

  // Prefetch all tree view data in parallel so first expand is instant
  Promise.all([
    branchesProvider.prefetch(),
    remotesProvider.prefetch(),
    tagsProvider.prefetch(),
    stashesProvider.prefetch(),
    worktreesProvider.prefetch(),
  ]).catch((err) => { console.warn('Git Graph+: sidebar prefetch failed:', err instanceof Error ? err.message : err); });

  // --- File Watcher ---
  // This watcher owns the sidebar; the graph panel runs its own FileWatcher
  // (with a smarter partial-refresh path). When the panel is open, calling
  // postRefresh() here just duplicated that panel watcher's graph refresh;
  // when it's closed there's no panel to refresh. So this only refreshes the
  // sidebar. (The sidebar refresh shares one debounce timer with the panel
  // watcher's onSidebarRefresh, so they coalesce rather than double up.)
  let fileWatcher = new FileWatcher(activeRepoPath, () => {
    refreshAll();
  });
  fileWatcher.enabled = readAutoRefresh();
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
      const firstRepo = repos[0].path;
      activeRepoPath = firstRepo;
      activeGitService = new GitService(activeRepoPath);
      activeGitService.setDefaultTimeout(readTimeoutMs());

      // Re-inject environment if needed
      if (builtinGit && builtinGit.exports) {
        try {
          const env = (builtinGit.exports as { getAPI(version: 1): { git?: { env?: Record<string, string> } } | undefined }).getAPI(1)?.git?.env;
          if (env) { activeGitService.setExtraEnv(env); }
        } catch { /* ignore */ }
      }
      
      // Update providers
      branchesProvider.setGitService(activeGitService);
      remotesProvider.setGitService(activeGitService);
      tagsProvider.setGitService(activeGitService);
      stashesProvider.setGitService(activeGitService);
      worktreesProvider.setGitService(activeGitService);

      // Update view descriptions
      const repoName = path.basename(activeRepoPath);
      branchesView.description = repoName;
      remotesView.description = repoName;
      tagsView.description = repoName;
      stashesView.description = repoName;
      worktreesView.description = repoName;

      // Update file watcher (sidebar-only; see the watcher above for why).
      fileWatcher.dispose();
      fileWatcher = new FileWatcher(activeRepoPath, () => {
        refreshAll();
      });
      fileWatcher.enabled = readAutoRefresh();
    }
  }).catch((err) => { console.warn('Git Graph+: repo discovery failed:', err instanceof Error ? err.message : err); });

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
      MainPanel.currentPanel?.sendRepoList(true).catch(() => {});
      doSidebarRefresh();
    }),
  );

  const sidebarViews: Array<{ view: vscode.TreeView<unknown>; provider: { refresh(): Promise<void> }; stale: boolean }> = [
    { view: branchesView as vscode.TreeView<unknown>, provider: branchesProvider, stale: false },
    { view: remotesView as vscode.TreeView<unknown>, provider: remotesProvider, stale: false },
    { view: tagsView as vscode.TreeView<unknown>, provider: tagsProvider, stale: false },
    { view: stashesView as vscode.TreeView<unknown>, provider: stashesProvider, stale: false },
    { view: worktreesView as vscode.TreeView<unknown>, provider: worktreesProvider, stale: false },
  ];
  for (const entry of sidebarViews) {
    let painted = false;
    context.subscriptions.push(entry.view.onDidChangeVisibility(e => {
      // A view first shown by expanding its collapsed section gets its items
      // at once, but VS Code lays its list out at zero height and paints the
      // rows only ~2 s later, when it updates the view's message. Setting the
      // message (to the same value) runs that update now.
      if (e.visible && !painted) {
        painted = true;
        const { message } = entry.view;
        entry.view.message = message;
      }
      if (e.visible && entry.stale) {
        entry.stale = false;
        entry.provider.refresh().catch(() => {});
      }
    }));
  }

  let sidebarRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  let sidebarRefreshing = false;
  let sidebarRefreshQueued = false;
  context.subscriptions.push({
    dispose: () => {
      if (sidebarRefreshTimer) {
        clearTimeout(sidebarRefreshTimer);
        sidebarRefreshTimer = null;
      }
    },
  });
  async function doSidebarRefresh() {
    if (sidebarRefreshing) { sidebarRefreshQueued = true; return; }
    sidebarRefreshing = true;
    try {
      // Only views the user can see are refreshed now; a hidden or collapsed
      // view is marked stale and refreshed when it becomes visible. Most of
      // the time the graph panel is in use and the sidebar isn't, so this
      // skips five git spawns per ref change that nobody would look at.
      await Promise.all(sidebarViews.map(v => {
        if (v.view.visible) { v.stale = false; return v.provider.refresh(); }
        v.stale = true;
        return undefined;
      }));

      // Reveal current branch in sidebar (auto-expands folders)
      // ONLY if the view is already visible to prevent jumping to the SCM tab
      const currentItem = branchesProvider.getCurrentItem();
      if (currentItem && branchesView.visible) {
        // Small delay to ensure the tree view has processed the data change
        setTimeout(() => {
          branchesView.reveal(currentItem, { select: false, focus: false, expand: true }).then(undefined, () => {});
        }, 100);
      }
    } finally {
      sidebarRefreshing = false;
      if (sidebarRefreshQueued) {
        sidebarRefreshQueued = false;
        // Re-run once more to pick up changes that arrived during refresh.
        doSidebarRefresh();
      }
    }
  }
  /** Run a git operation started from the sidebar: refresh the sidebar and
   *  the graph after it, show `success` if given, and report a failure. */
  function runSidebarOp(op: () => Promise<unknown>, success?: string): Promise<void> {
    return op().then(() => {
      refreshAll();
      MainPanel.currentPanel?.postRefresh();
      if (success) vscode.window.showInformationMessage(success);
    }, showOpError);
  }

  function refreshAll() {
    if (sidebarRefreshTimer) { clearTimeout(sidebarRefreshTimer); }
    sidebarRefreshTimer = setTimeout(() => {
      sidebarRefreshTimer = null;
      doSidebarRefresh();
    }, 300);
  }

  function switchToRepo(newPath: string) {
    if (samePath(newPath, activeRepoPath)) { return; }
    activeRepoPath = newPath;
    activeGitService = new GitService(newPath);
    activeGitService.setDefaultTimeout(readTimeoutMs());

    if (builtinGit) {
      const ext = builtinGit.exports;
      if (ext) {
        try {
          const env = ext.getAPI(1)?.git?.env;
          if (env) { activeGitService.setExtraEnv(env); }
        } catch { /* ignore */ }
      }
    }

    branchesProvider.setGitService(activeGitService);
    remotesProvider.setGitService(activeGitService);
    tagsProvider.setGitService(activeGitService);
    stashesProvider.setGitService(activeGitService);
    worktreesProvider.setGitService(activeGitService);

    const repoName = path.basename(newPath);
    branchesView.description = repoName;
    remotesView.description = repoName;
    tagsView.description = repoName;
    stashesView.description = repoName;
    worktreesView.description = repoName;

    fileWatcher.dispose();
    fileWatcher = new FileWatcher(newPath, () => {
      refreshAll();
    });
    fileWatcher.enabled = readAutoRefresh();

    // If the webview panel is open, sync it to the new repo as well.
    // MainPanel.switchRepo() will call onRepoChange → switchToRepo again,
    // but the path.resolve guard above prevents an infinite loop.
    MainPanel.currentPanel?.switchRepo(newPath);

    refreshAll();
  }

  MainPanel.onSidebarRefresh = refreshAll;
  MainPanel.onRepoChange = switchToRepo;

  function getWorktreeUri(wtItem: { worktree?: { path?: string } } | undefined): vscode.Uri | undefined {
    const wtPath = wtItem?.worktree?.path;
    return wtPath ? vscode.Uri.file(wtPath) : undefined;
  }

  function openWorktree(wtItem: { worktree?: { path?: string } } | undefined): void {
    const uri = getWorktreeUri(wtItem);
    if (!uri) { return; }
    vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: true });
  }

  function openWorktreeInFileExplorer(wtItem: { worktree?: { path?: string } } | undefined): void {
    const uri = getWorktreeUri(wtItem);
    if (!uri) { return; }
    // VS Code's own Explorer action: shows the folder in Finder / Explorer /
    // the Linux file manager the same way on every platform.
    void vscode.commands.executeCommand('revealFileInOS', uri);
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
    }).catch(() => {});
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('git-graph-plus.open', async (sourceControl?: vscode.SourceControl) => {
      // Without git the graph can only show errors; explain instead.
      if (!(await isGitAvailable())) { void showGitNotFound(); return; }
      if (sourceControl?.rootUri) { switchToRepo(sourceControl.rootUri.fsPath); }
      MainPanel.createOrShow(context.extensionUri, activeRepoPath);
    }),
    vscode.commands.registerCommand('gitGraphPlus.open', async (sourceControl?: vscode.SourceControl) => {
      // Without git the graph can only show errors; explain instead.
      if (!(await isGitAvailable())) { void showGitNotFound(); return; }
      if (sourceControl?.rootUri) { switchToRepo(sourceControl.rootUri.fsPath); }
      MainPanel.createOrShow(context.extensionUri, activeRepoPath);
    }),
    vscode.commands.registerCommand('gitGraphPlus.refresh', () => {
      refreshAll();
      MainPanel.currentPanel?.postRefresh();
    }),
    vscode.commands.registerCommand('gitGraphPlus.fetch', () => {
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'fetch' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.pull', () => {
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'pull' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.push', () => {
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'push' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.publishBranch', () => {
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'push' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.checkoutBranch', (item: { branch?: BranchInfo; tag?: TagInfo } | undefined) => {
      // Also bound to the Tags view: a tag checks out as a detached HEAD.
      // The full ref keeps a same-named branch from winning the lookup.
      const ref = item?.branch?.name
        ?? (item?.tag?.name ? `refs/tags/${item.tag.name}` : undefined);
      if (ref) {
        void runSidebarOp(() => activeGitService.checkout(ref));
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.checkoutRemoteBranch', (branchItem: BranchArg) => {
      if (branchItem?.branch) {
        const ref = branchItem.branch.name; // e.g. origin/main
        const localName = remoteBranchParts(branchItem.branch).branch;
        MainPanel.showModalWithPanel(context.extensionUri, { modal: 'checkoutRemote', remoteName: ref, localName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteRemoteBranch', (branchItem: BranchArg) => {
      const branch = branchItem?.branch;
      if (branch?.name) {
        const { remote, branch: name } = remoteBranchParts(branch);
        MainPanel.showModalWithPanel(context.extensionUri, { modal: 'deleteRemoteBranch', remote, name });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.mergeBranch', (branchItem: BranchArg) => {
      const branchName = branchItem?.branch?.name;
      if (branchName) {
        MainPanel.showModalWithPanel(context.extensionUri, { modal: 'mergeBranch', branchName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashApply', (stashItem: StashArg) => {
      // Item-only command: without a stash item, do nothing rather than fall
      // back to stash@{0} and apply a stash the user never picked.
      const index = stashItem?.stash?.index;
      if (typeof index !== 'number') return;
      void runSidebarOp(() => activeGitService.stashApply(index));
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashPop', (stashItem: StashArg) => {
      const stash = stashItem?.stash;
      if (typeof stash?.index !== 'number') return;
      const { index } = stash;
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'stashPop', index, message: stash.message || `stash@{${index}}` });
    }),
    vscode.commands.registerCommand('gitGraphPlus.createBranch', () => {
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'createBranch' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashSave', () => {
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'stashSave' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.createTag', () => {
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'createTag' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.pushTag', (tagItem: TagArg) => {
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        void runSidebarOp(() => activeGitService.pushTag(tagName), t('tagPushed', tagName));
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.pushAllTags', () => {
      void runSidebarOp(() => activeGitService.pushAllTags(), t('allTagsPushed'));
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteRemoteTag', (tagItem: TagArg) => {
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        MainPanel.showModalWithPanel(context.extensionUri, { modal: 'deleteRemoteTag', tagName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteBranch', (branchItem: BranchArg) => {
      const branchName = branchItem?.branch?.name;
      if (branchName) {
        MainPanel.showModalWithPanel(context.extensionUri, { modal: 'deleteBranch', branchName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.renameBranch', (branchItem: BranchArg) => {
      const oldName = branchItem?.branch?.name;
      if (oldName) {
        MainPanel.showModalWithPanel(context.extensionUri, { modal: 'renameBranch', branchName: oldName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteTag', (tagItem: TagArg) => {
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        MainPanel.showModalWithPanel(context.extensionUri, { modal: 'deleteTag', tagName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashDrop', (stashItem: StashArg) => {
      const stash = stashItem?.stash;
      if (typeof stash?.index !== 'number') return;
      const { index } = stash;
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'stashDrop', index, message: stash.message || `stash@{${index}}` });
    }),
    vscode.commands.registerCommand('gitGraphPlus.addWorktree', async () => {
      const defaultPath = await resolveDefaultWorktreePath(activeGitService, activeRepoPath);
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'addWorktree', defaultPath });
    }),
    vscode.commands.registerCommand('gitGraphPlus.manageRemotes', () => {
      MainPanel.showModalWithPanel(context.extensionUri, { modal: 'manageRemotes' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.openRemoteInBrowser', async (remoteItem: RemoteArg) => {
      const name = remoteItem?.remote?.name;
      if (!name) return;
      try {
        await openRemoteInBrowser(activeGitService, name);
      } catch (err) {
        showOpError(err);
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.removeRemote', async (remoteItem: RemoteArg) => {
      const name = remoteItem?.remote?.name;
      if (!name) return;
      const removeLabel = t('removeRemoteButton');
      const choice = await vscode.window.showWarningMessage(
        t('confirmRemoveRemote', name),
        { modal: true },
        removeLabel,
      );
      if (choice !== removeLabel) return;
      await runSidebarOp(() => activeGitService.removeRemote(name), t('remoteRemoved', name));
    }),
    vscode.commands.registerCommand('gitGraphPlus.pruneWorktrees', () => {
      void runSidebarOp(() => activeGitService.worktreePrune(), t('worktreesPruned'));
    }),
    // Sidebar branch/remote branch/tag click: show its commit in the graph.
    // Tree data carries abbreviated hashes; resolve the full one so a commit
    // already in the loaded log is selected in place rather than pinned.
    vscode.commands.registerCommand('gitGraphPlus.showRefInGraph', async (arg?: { hash?: string }) => {
      const short = arg?.hash;
      if (!short) return;
      const repoPath = activeRepoPath;
      const found = await activeGitService.searchByHash(short).catch(() => null);
      MainPanel.revealInGraph(context.extensionUri, repoPath, found?.hash ?? short);
    }),
    // Sidebar stash click: open the stash in the graph with its changes shown.
    // Apply/Pop/Drop stay on the item's right-click menu.
    vscode.commands.registerCommand('gitGraphPlus.showStashInGraph', (stashItem: StashArg) => {
      const hash = stashItem?.stash?.hash;
      if (hash) {
        MainPanel.revealInGraph(context.extensionUri, activeRepoPath, hash);
      }
    }),
    // Open a stash's changes in VS Code's multi-diff editor (#128).
    vscode.commands.registerCommand('gitGraphPlus.openStashInMultiDiff', async (stashItem: StashArg) => {
      const stash = stashItem?.stash;
      if (!stash?.hash) return;
      try {
        await openStashInMultiDiff(activeGitService, { ...stash, hash: stash.hash });
      } catch (err) {
        showOpError(err);
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.checkoutRemoteBranchExplicit', (branch: BranchInfo | undefined) => {
      if (branch) {
        const localName = remoteBranchParts(branch).branch;
        MainPanel.showModalWithPanel(context.extensionUri, { modal: 'checkoutRemote', remoteName: branch.name, localName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteRemoteBranchExplicit', (branch: BranchInfo | undefined) => {
      if (branch) {
        const { remote, branch: branchName } = remoteBranchParts(branch);
        MainPanel.showModalWithPanel(context.extensionUri, { modal: 'deleteRemoteBranch', remote, name: branchName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.openWorktree', openWorktree),
    vscode.commands.registerCommand('gitGraphPlus.openWorktreeInFileExplorer', openWorktreeInFileExplorer),
    vscode.commands.registerCommand('gitGraphPlus.removeWorktree', (wtItem: WorktreeArg) => {
      if (wtItem?.worktree) {
        const wtPath = wtItem.worktree.path;
        const wtBranch = wtItem.worktree.branch;
        MainPanel.showModalWithPanel(context.extensionUri, { modal: 'removeWorktree', path: wtPath, branch: wtBranch });
      }
    }),
  );
}

export function deactivate() {
  MainPanel.onSidebarRefresh = null;
  MainPanel.onRepoChange = null;
}
