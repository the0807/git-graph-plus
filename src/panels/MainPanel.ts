import * as vscode from 'vscode';
import * as path from 'path';
import { readFile, access } from 'fs/promises';
import { GitService, GitError } from '../git/git-service';
import { isAuthFailure, transportFromRemoteUrl } from '../git/git-error-formatter';
import { errorMessageOf } from '../utils/error-message';
import { splitUpstreamRef } from '../git/git-parser';
import { samePath } from '../utils/path';
import { readTimeoutMs, readInitialCommitCount, readLoadMoreCommitCount, readAutoLoadHistory, readInteractiveRebaseMode, readShowReflogCommits, readShowSignatureStatus, readRenderMarkdownInGraph, readDoubleClickCheckout, readAvatarMode, readDateFormat, readCommitDetailsDefaultTab, readDiffEncoding, readGraphStyle, readAutoWriteCommitGraph, readAutoRefresh, readGraphSortOrder, readBranchBadgeBarWidth, readBranchColorsSetting, readGraphColors, readCommitLinkSettings, readLocaleSetting, readModalDefaults } from '../utils/config';
import { buildFullGraph, type FullGraphData } from '../git/git-graph-builder';
import { applyGraphFilters, SIMPLIFIED } from '../git/commit-filter';
import type { BranchData, BranchInfo, Commit, CommitGraphData, ConflictPrediction } from '../git/types';
import { compileBranchColorRules, makeBranchColorResolver } from '../git/branch-color-resolver';
import { triggerVSCodeGitAuth } from '../git/vscode-git-bridge';
import { FileWatcher } from '../services/file-watcher';
import { AvatarCache } from '../services/avatar-cache';
import { resolveGitDirs, shouldRefreshGraph } from '../services/file-watcher-helpers';
import { RepoDiscoveryService, RepoInfo } from '../services/repo-discovery';
import type { WebviewMessage, ExtensionMessage, ShowModalPayload } from '../utils/message-bus';
import { resolveCommitLinkRules, type LinkRule } from '../git/commit-link-rules';
import {
  resolveRepoRelativePath as resolveRepoRelativePathUtil,
  assertSafeArgPath as assertSafeArgPathUtil,
} from '../utils/path-validation';
import { SequenceGuard } from '../utils/sequence-guard';
import { MESSAGE_HANDLERS, type PanelContext } from './handlers';
import { loadFileIconTheme } from '../services/file-icon-theme';
import { buildLanguageMaps, type FileIconTheme } from '../utils/icon-theme';
import { findColorTheme, loadColorTheme } from '../utils/color-theme';
import { collectGrammars, loadGrammarBundle, type GrammarContribution } from '../utils/grammars';
import { t } from '../utils/l10n';
import { webviewCsp } from '../utils/webview-csp';
import { toGitUri } from '../utils/git-uri';

export class MainPanel {
  public static currentPanel: MainPanel | undefined;
  private static readonly viewType = 'gitGraphPlus';
  private static savedRemoteFilter: string[] | undefined = undefined;
  private static savedBranchFilter: string[] | undefined = undefined;
  // Graph view state (#95 Simplify + collapsed merges), kept for the session
  // like the filters above and restored by the next panel's first getLog.
  private static savedSimplifyGraph = false;
  private static savedCollapsedMerges: string[] = [];
  private static extraEnv: Record<string, string> | undefined = undefined;
  // Shared across panels in this extension host. The on-disk cache lives under
  // globalStorage so every VS Code window reuses the same avatars instead of
  // each one re-fetching from gravatar.com (issue #38).
  private static avatarCacheDir: string | undefined = undefined;
  private static avatarCache: AvatarCache | undefined = undefined;

  readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  repoPath: string;
  gitService: GitService;
  private fileWatcher: FileWatcher;
  private disposables: vscode.Disposable[] = [];
  allConflictFiles: string[] = [];
  currentLimit = 1000;
  currentRemoteFilter: string[] | undefined = undefined;
  currentBranchFilter: string[] | undefined = undefined;
  isFirstGetLog = true;
  private graphStateRestored = false;
  simplifyGraph = false;
  collapsedMerges = new Set<string>();
  /** Last normal (unpinned) log, so view toggles re-render without git log. */
  rawLog: { commits: Commit[]; branches: BranchInfo[]; hasMore: boolean; remoteFilter: string[] | undefined; branchFilter: string[] | undefined; limit: number } | null = null;
  /** Layout of the unfiltered rawLog, reused when every view filter is off. */
  private fullGraphCache: { raw: Commit[]; data: FullGraphData } | null = null;
  logSequence = new SequenceGuard();
  searchSequence = new SequenceGuard();
  reflogSequence = new SequenceGuard();
  statsSequence = new SequenceGuard();
  private repoGeneration = 0;
  // Two independent guards: selecting a commit (loads its file list) and
  // selecting a file (loads that file's diff) are different axes, so a file
  // request must not invalidate a pending commit-files request and vice versa.
  // getFileDiff and getUncommittedFileDiff share `fileDiffSequence` because
  // both deliver `fileDiffData` to the same panel — a newer file selection
  // should supersede an older one regardless of committed/uncommitted source.
  commitFilesSequence = new SequenceGuard();
  fileDiffSequence = new SequenceGuard();
  multiCommitSectionsSequence = new SequenceGuard();
  cachedRepos: RepoInfo[] = [];
  private disposed = false;
  public static onSidebarRefresh: (() => void) | null = null;
  public static onRepoChange: ((repoPath: string) => void) | null = null;

  /** Safe postMessage: drops messages after disposal and swallows the throw
   *  that VS Code raises if the underlying webview has gone away. Use this
   *  in every async path that may resolve after the user closes the panel. */
  post(msg: ExtensionMessage): void {
    if (this.disposed) return;
    try {
      this.panel.webview.postMessage(msg);
    } catch {
      // Webview was torn down between our check and the call (e.g., user
      // closed the panel mid-flight). Nothing to do.
    }
  }

  /**
   * Posts LFS file status (local) and lock status (lock server). Locks are only
   * requested when the repo actually tracks LFS files, so repos without LFS
   * never touch the lock server (issue #70).
   */
  async postLfsData(): Promise<void> {
    const files = await this.gitService.lfsLsFiles();
    const locks = files.length > 0 ? await this.gitService.lfsLocks() : [];
    this.post({ type: 'lfsData', payload: { files, locks } });
  }

  public static setExtraEnv(env: Record<string, string>): void {
    this.extraEnv = env;
    if (this.currentPanel) {
      this.currentPanel.gitService.setExtraEnv(env);
    }
  }

  /** Directory for the persistent avatar cache (typically under globalStorage). */
  public static setAvatarCacheDir(dir: string): void {
    this.avatarCacheDir = dir;
  }

  private static globalState: vscode.Memento | undefined;
  public static setGlobalState(memento: vscode.Memento): void {
    MainPanel.globalState = memento;
  }

  private static readUiPrefs(): { diffMode: 'inline' | 'side-by-side'; fileViewMode: 'tree' | 'list'; fileSortKey: 'path' | 'name' | 'status' } {
    const stored = MainPanel.globalState?.get<{ diffMode?: 'inline' | 'side-by-side'; fileViewMode?: 'tree' | 'list'; fileSortKey?: 'path' | 'name' | 'status' }>('gitGraphPlus.uiPrefs') ?? {};
    return { diffMode: stored.diffMode ?? 'inline', fileViewMode: stored.fileViewMode ?? 'tree', fileSortKey: stored.fileSortKey ?? 'path' };
  }

  private static getAvatarCache(): AvatarCache {
    if (!this.avatarCache) {
      this.avatarCache = new AvatarCache(this.avatarCacheDir ?? null);
    }
    return this.avatarCache;
  }

  resolveRepoRelativePath(rel: unknown, op: string): string {
    return resolveRepoRelativePathUtil(this.repoPath, rel, op);
  }

  assertSafeArgPath(p: unknown, op: string): string {
    return assertSafeArgPathUtil(p, op);
  }

  private createGitService(repoPath: string): GitService {
    const svc = new GitService(repoPath);
    if (MainPanel.extraEnv) svc.setExtraEnv(MainPanel.extraEnv);
    svc.setWarningHandler(msg => {
      // Surface non-fatal git failures (e.g., stash log / uncommitted status / remote list
      // failures) to the webview so the user knows the displayed graph may be incomplete.
      this.post({ type: 'error', payload: { message: `Git Graph+: ${msg}` } });
    });
    // On auth failure (missing/invalid HTTPS credentials), route through the
    // built-in `vscode.git` extension so the user sees the same credential
    // prompt as the SCM panel. Once they sign in, the OS credential helper
    // caches it and our retried spawn-based command succeeds.
    svc.setAuthRetryHandler(remote => triggerVSCodeGitAuth(repoPath, remote));
    svc.setDefaultTimeout(readTimeoutMs());
    svc.setFallbackEncoding(readDiffEncoding(repoPath));
    return svc;
  }

  /**
   * Use VS Code's built-in Git extension as an authoritative source for repos
   * already discovered by the editor. The filesystem scanner below is still
   * useful as a fallback/supplement, but it intentionally has depth/ignore
   * limits and can miss repos that VS Code's SCM view already knows about.
   */
  private async getVsCodeGitRepoPaths(): Promise<string[]> {
    try {
      const gitExtension = vscode.extensions.getExtension('vscode.git');
      if (!gitExtension) return [];

      const extensionExports = gitExtension.isActive
        ? gitExtension.exports
        : await gitExtension.activate();
      const api = (extensionExports as {
        getAPI?: (version: number) => {
          repositories?: Array<{ rootUri?: vscode.Uri }>;
        };
      } | undefined)?.getAPI?.(1);

      return (api?.repositories ?? [])
        .map(repo => repo.rootUri?.fsPath)
        .filter((repoPath): repoPath is string => typeof repoPath === 'string' && repoPath.length > 0);
    } catch {
      return [];
    }
  }

  makeBranchColorResolver(): (name: string) => string | undefined {
    return makeBranchColorResolver(compileBranchColorRules(readBranchColorsSetting()));
  }

  // Resolve commit-message link rules from settings + the origin remote URL.
  private async getCommitLinkRules(): Promise<LinkRule[]> {
    const { custom, autoDetect, forgeHosts } = readCommitLinkSettings();
    let remoteUrl: string | null = null;
    if (autoDetect) {
      try {
        remoteUrl = await this.gitService.getRemoteWebSourceUrl('origin');
      } catch {
        // No origin (or no remote) — built-in detection simply yields nothing.
        remoteUrl = null;
      }
    }
    return resolveCommitLinkRules(custom, autoDetect, remoteUrl, forgeHosts);
  }

  private async postCommitLinkRules(): Promise<void> {
    const rules = await this.getCommitLinkRules();
    this.post({ type: 'setCommitLinkRules', payload: { rules } });
  }

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    repoPath: string
  ) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.repoPath = repoPath;
    this.gitService = this.createGitService(repoPath);

    this.fileWatcher = new FileWatcher(repoPath, (what) => {
      this.onRepoChanged(what);
    });
    this.fileWatcher.enabled = readAutoRefresh();
    this.disposables.push(this.fileWatcher);

    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('gitGraphPlus.autoRefresh')) {
          this.fileWatcher.enabled = readAutoRefresh();
        }
        if (e.affectsConfiguration('gitGraphPlus.graphSortOrder')) {
          this.refreshAll();
        }
        if (e.affectsConfiguration('gitGraphPlus.locale')) {
          this.post({ type: 'setLocale', payload: { locale: MainPanel.resolveLocale() } });
        }
        if (e.affectsConfiguration('gitGraphPlus.interactiveRebase.mode')) {
          this.post({ type: 'setInteractiveRebaseMode', payload: { mode: readInteractiveRebaseMode() } });
        }
        if (e.affectsConfiguration('gitGraphPlus.defaults')) {
          this.post({ type: 'setDefaults', payload: readModalDefaults() });
        }
        if (e.affectsConfiguration('gitGraphPlus.branchBadgeBarThickness')) {
          this.post({ type: 'setBadgeBarThickness', payload: { width: readBranchBadgeBarWidth() } });
        }
        if (e.affectsConfiguration('gitGraphPlus.loadMoreCommitCount')) {
          this.post({ type: 'setLoadMoreCount', payload: { count: readLoadMoreCommitCount() } });
        }
        if (e.affectsConfiguration('gitGraphPlus.graphStyle')) {
          this.post({ type: 'setGraphStyle', payload: { style: readGraphStyle() } });
        }
        if (e.affectsConfiguration('gitGraphPlus.autoLoadHistory')) {
          this.post({ type: 'setAutoLoadHistory', payload: { enabled: readAutoLoadHistory() } });
        }
        if (e.affectsConfiguration('gitGraphPlus.commitDetails.defaultTab')) {
          this.post({ type: 'setCommitDetailsDefaultTab', payload: { tab: readCommitDetailsDefaultTab() } });
        }
        if (e.affectsConfiguration('gitGraphPlus.showSignatureStatus')) {
          // Icons are fetched lazily by the webview, so no log reload is needed.
          this.post({ type: 'setShowSignatureStatus', payload: { enabled: readShowSignatureStatus() } });
        }
        if (e.affectsConfiguration('gitGraphPlus.renderMarkdownInGraph')) {
          this.post({ type: 'setRenderMarkdownInGraph', payload: { enabled: readRenderMarkdownInGraph() } });
        }
        if (e.affectsConfiguration('gitGraphPlus.doubleClickCheckout')) {
          this.post({ type: 'setDoubleClickCheckout', payload: readDoubleClickCheckout() });
        }
        if (e.affectsConfiguration('gitGraphPlus.avatars') || e.affectsConfiguration('gitGraphPlus.showAvatars')) {
          this.post({ type: 'setAvatarMode', payload: { mode: readAvatarMode() } });
        }
        if (
          e.affectsConfiguration('gitGraphPlus.dateType') ||
          e.affectsConfiguration('gitGraphPlus.dateFormat') ||
          e.affectsConfiguration('gitGraphPlus.dateFormatPattern') ||
          e.affectsConfiguration('gitGraphPlus.dateLocale')
        ) {
          this.post({ type: 'setDateFormat', payload: readDateFormat() });
        }
        if (e.affectsConfiguration('gitGraphPlus.showReflogCommits')) {
          this.post({ type: 'setShowReflogCommits', payload: { enabled: readShowReflogCommits() } });
          this.refreshAll();
        }
        if (e.affectsConfiguration('gitGraphPlus.branchColors')) {
          this.refreshAll();
        }
        if (e.affectsConfiguration('gitGraphPlus.graphColors')) {
          this.post({ type: 'setGraphColors', payload: { colors: readGraphColors() } });
        }
        if (
          e.affectsConfiguration('gitGraphPlus.commitMessageLinks') ||
          e.affectsConfiguration('gitGraphPlus.autoDetectRepoLinks') ||
          e.affectsConfiguration('gitGraphPlus.repoLinkHosts')
        ) {
          void this.postCommitLinkRules();
        }
        if (e.affectsConfiguration('workbench.tree.indent') || e.affectsConfiguration('workbench.tree.renderIndentGuides')) {
          this.postTreeSettings();
        }
        if (e.affectsConfiguration('workbench.iconTheme')) {
          void this.postFileIconTheme().catch(() => {});
        }
        if (e.affectsConfiguration('gitGraphPlus.timeout')) {
          this.gitService.setDefaultTimeout(readTimeoutMs());
        }
        if (e.affectsConfiguration('gitGraphPlus.diffEncoding') || e.affectsConfiguration('files.encoding')) {
          // Applies to the next diff the user opens.
          this.gitService.setFallbackEncoding(readDiffEncoding(this.repoPath));
        }
      })
    );

    // Light/high-contrast themes pick different icon variants; resend the kind.
    const colorThemeSub = vscode.window.onDidChangeActiveColorTheme?.(() => {
      this.post({ type: 'setFileIconTheme', payload: { theme: this.fileIconTheme, kind: MainPanel.colorThemeKind() } });
      void this.postSyntaxTheme().catch(() => {});
    });
    if (colorThemeSub) this.disposables.push(colorThemeSub);

    this.panel.webview.html = this.getHtmlForWebview(this.panel.webview);

    // Posted now, and again on `webviewReady`: messages that arrive before the
    // webview script has attached its listener are dropped, so on first open
    // these could be lost and the settings ignored until changed.
    this.postInitialSettings();

    this.panel.webview.onDidReceiveMessage(
      (message: WebviewMessage) => this.handleMessage(message),
      null,
      this.disposables
    );

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    // Discover repos (including submodules) once on init
    this.sendRepoList();
    this.maybeWriteCommitGraph();
  }

  public static createOrShow(extensionUri: vscode.Uri, repoPathHint?: string): void {
    let repoPath: string | undefined = repoPathHint;

    if (!repoPath) {
      // Try to find the repo associated with the active editor
      const activeEditor = vscode.window.activeTextEditor;
      if (activeEditor) {
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(activeEditor.document.uri);
        if (workspaceFolder) {
          repoPath = workspaceFolder.uri.fsPath;
        }
      }
    }

    // Fallback to first workspace folder
    if (!repoPath) {
      repoPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    }

    if (!repoPath) {
      vscode.window.showWarningMessage('Git Graph+: No workspace folder open.');
      return;
    }

    if (MainPanel.currentPanel) {
      // If a specific repo is requested, switch to it before revealing
      if (repoPathHint && MainPanel.currentPanel.repoPath !== repoPathHint) {
        MainPanel.currentPanel.switchRepo(repoPathHint);
      }
      // No column: reveal where the user left it instead of pulling it back
      // into the first editor group.
      MainPanel.currentPanel.panel.reveal();
      return;
    }

    // Open in the active editor group, like any other editor.
    const panel = vscode.window.createWebviewPanel(
      MainPanel.viewType,
      'Git Graph+',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: MainPanel.baseResourceRoots(extensionUri),
      }
    );

    MainPanel.attach(panel, extensionUri, repoPath);
  }

  /** Webview type id, for registering the panel serializer. */
  public static readonly panelViewType = MainPanel.viewType;

  /**
   * Restore a graph tab VS Code kept across a window reload. The serializer
   * hands back a bare panel: its options and icon are set again here, then it
   * is wired up exactly like a newly created one. A second restored panel
   * (only possible from an older session) is closed, keeping the single-panel
   * invariant.
   */
  public static revive(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, repoPath: string): void {
    if (MainPanel.currentPanel) {
      panel.dispose();
      return;
    }
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: MainPanel.baseResourceRoots(extensionUri),
    };
    MainPanel.attach(panel, extensionUri, repoPath);
  }

  private static attach(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, repoPath: string): void {
    // Set tab icon (light bg → dark icon, dark bg → light icon)
    panel.iconPath = {
      light: vscode.Uri.joinPath(extensionUri, 'resources', 'icon-light.svg'),
      dark: vscode.Uri.joinPath(extensionUri, 'resources', 'icon-dark.svg'),
    };
    MainPanel.currentPanel = new MainPanel(panel, extensionUri, repoPath);
  }

  public async postRefresh(): Promise<void> {
    await this.refreshAll();
  }

  /**
   * Point the panel at a different repo: rebuild the GitService, reset
   * repo-specific state, swap the file watcher, notify repo-bound webview
   * widgets, and notify the sidebar. Callers still own posting the repo list
   * and triggering the refresh.
   *
   * NOTE: the sequence guards (logSequence/searchSequence/*Sequence) are
   * intentionally NOT reset. They stay monotonic for the panel's lifetime and
   * are advanced on repo switches so any request still in flight against the old
   * repo cannot paint stale data over the current repo.
   */
  swapRepo(newPath: string): void {
    this.repoGeneration++;
    this.logSequence.invalidate();
    this.searchSequence.invalidate();
    this.reflogSequence.invalidate();
    this.statsSequence.invalidate();
    this.commitFilesSequence.invalidate();
    this.fileDiffSequence.invalidate();
    this.multiCommitSectionsSequence.invalidate();

    this.repoPath = newPath;
    this.gitService = this.createGitService(newPath);

    this.allConflictFiles = [];
    this.isFirstGetLog = true;
    this.currentRemoteFilter = undefined;
    this.currentBranchFilter = undefined;
    // Collapsed merges are hashes of the old repo; Simplify is a view mode and stays.
    this.collapsedMerges.clear();
    this.rawLog = null;
    this.fullGraphCache = null;

    const oldWatcher = this.fileWatcher;
    oldWatcher.dispose();
    const oldIdx = this.disposables.indexOf(oldWatcher);
    if (oldIdx >= 0) { this.disposables.splice(oldIdx, 1); }
    this.fileWatcher = new FileWatcher(newPath, (what) => this.onRepoChanged(what));
    this.fileWatcher.enabled = readAutoRefresh();
    this.disposables.push(this.fileWatcher);

    MainPanel.onRepoChange?.(newPath);
    this.post({ type: 'repoChanged', payload: { what: 'repo' } });
    this.maybeWriteCommitGraph();
  }

  public async switchRepo(newPath: string): Promise<void> {
    if (samePath(newPath, this.repoPath)) { return; }
    this.swapRepo(newPath);

    // The discovered list can lag behind the repo VS Code's SCM switched to
    // (e.g. it sits deeper than discovery scans). Add the active repo so the
    // webview can resolve its header/dropdown entry instead of falling back to
    // the first repo while the graph already shows the new one. See issue #96.
    if (!this.cachedRepos.some(r => samePath(r.path, this.repoPath))) {
      this.cachedRepos = [...this.cachedRepos, { path: this.repoPath, name: path.basename(this.repoPath), type: 'root' }];
    }

    this.post({
      type: 'repoList',
      payload: { repos: this.cachedRepos, active: this.repoPath },
    });

    await this.refreshAll();
  }

  public postShowModal(payload: ShowModalPayload): void {
    this.panel.reveal();
    this.post({ type: 'showModal', payload });
  }

  private static pendingModal: ShowModalPayload | null = null;

  public static showModalWithPanel(extensionUri: vscode.Uri, payload: ShowModalPayload): void {
    if (MainPanel.currentPanel) {
      MainPanel.currentPanel.postShowModal(payload);
    } else {
      MainPanel.pendingModal = payload;
      MainPanel.createOrShow(extensionUri);
    }
  }

  private static baseResourceRoots(extensionUri: vscode.Uri): vscode.Uri[] {
    return [
      vscode.Uri.joinPath(extensionUri, 'webview-ui', 'dist'),
      vscode.Uri.joinPath(extensionUri, 'node_modules', '@vscode', 'codicons', 'dist'),
    ];
  }

  private fileIconTheme: FileIconTheme | null = null;

  private postTreeSettings(): void {
    const cfg = vscode.workspace.getConfiguration('workbench.tree');
    const indent = cfg.get<number>('indent', 8);
    const guides = cfg.get<string>('renderIndentGuides', 'onHover');
    this.post({
      type: 'setTreeSettings',
      payload: {
        // VS Code clamps the setting to 4..40.
        indent: Math.min(40, Math.max(4, Number.isFinite(indent) ? indent : 8)),
        renderIndentGuides: guides === 'none' || guides === 'always' ? guides : 'onHover',
      },
    });
  }

  private static colorThemeKind(): 'light' | 'dark' | 'highContrast' | 'highContrastLight' {
    switch (vscode.window.activeColorTheme?.kind) {
      case 1: return 'light';
      case 3: return 'highContrast';
      case 4: return 'highContrastLight';
      default: return 'dark';
    }
  }

  /**
   * Load the file icon theme for the details file list (issue #60): the user's
   * image-based theme, else the bundled Material Icon Theme. Its folder is
   * added to localResourceRoots so the webview can load the SVGs.
   */
  private async postFileIconTheme(): Promise<void> {
    const bundledRoot = path.join(this.extensionUri.fsPath, 'node_modules', 'material-icon-theme');
    const loaded = await loadFileIconTheme({
      iconThemeId: vscode.workspace.getConfiguration('workbench').get<string | null>('iconTheme'),
      extensions: (vscode.extensions?.all ?? []) as never,
      bundledRoot,
      bundledManifest: path.join(bundledRoot, 'dist', 'material-icons.json'),
      readFile: p => readFile(p, 'utf8'),
      toUri: p => this.panel.webview.asWebviewUri(vscode.Uri.file(p)).toString(),
    });
    if (loaded) {
      this.panel.webview.options = {
        ...this.panel.webview.options,
        localResourceRoots: [...MainPanel.baseResourceRoots(this.extensionUri), vscode.Uri.file(loaded.resourceRoot)],
      };
    }
    this.fileIconTheme = loaded?.theme ?? null;
    this.post({ type: 'setFileIconTheme', payload: { theme: this.fileIconTheme, kind: MainPanel.colorThemeKind() } });
  }

  private grammars: GrammarContribution[] | null = null;

  /**
   * Send the user's color theme and language maps so the diff view highlights
   * code like the editor does (issue #60). A null theme means "use Dark+/Light+".
   */
  private async postSyntaxTheme(): Promise<void> {
    const extensions = vscode.extensions?.all ?? [];
    const themeId = vscode.workspace.getConfiguration('workbench').get<string>('colorTheme');
    const located = findColorTheme(themeId, extensions);
    const theme = located ? await loadColorTheme(located.manifest, located.type, p => readFile(p, 'utf8')) : null;
    const languages = buildLanguageMaps(
      extensions.flatMap(e => (e.packageJSON as { contributes?: { languages?: [] } })?.contributes?.languages ?? []),
    );
    this.post({ type: 'setSyntaxTheme', payload: { theme, languages } });
  }

  async postGrammar(requestId: string, languageId: string): Promise<void> {
    this.grammars ??= collectGrammars(vscode.extensions?.all ?? []);
    const registrations = await loadGrammarBundle(languageId, this.grammars, p => readFile(p, 'utf8')).catch(() => null);
    this.post({ type: 'grammarData', payload: { requestId, languageId, registrations } });
  }

  private static pendingReveal: string | null = null;

  /**
   * Show `hash` in the graph with the details panel on its Changes tab
   * (sidebar stash click). An open panel on the same repo gets it right away;
   * otherwise it is queued and sent once the (new or switched) webview has
   * loaded, so the reveal can find the commit in the normal graph first.
   */
  public static revealInGraph(extensionUri: vscode.Uri, repoPath: string, hash: string): void {
    const current = MainPanel.currentPanel;
    if (current && samePath(current.repoPath, repoPath)) {
      current.panel.reveal();
      current.postRevealCommit(hash);
      return;
    }
    if (current) {
      current.panel.reveal();
      void current.switchRepo(repoPath).then(() => current.postRevealCommit(hash));
      return;
    }
    MainPanel.pendingReveal = hash;
    MainPanel.createOrShow(extensionUri, repoPath);
  }

  /**
   * The remote a failed network op talked to, for picking the SSH/HTTPS auth
   * hint: the one the message named, else the current branch's upstream remote
   * (what a bare fetch/pull/push uses), else origin.
   */
  private async remoteOfFailedOp(message: WebviewMessage): Promise<string> {
    const payload = 'payload' in message ? message.payload as { remote?: unknown } | undefined : undefined;
    if (typeof payload?.remote === 'string' && payload.remote) return payload.remote;
    try {
      const [branches, remotes] = await Promise.all([this.gitService.branches(), this.gitService.remotes()]);
      const upstream = branches.find(b => b.current && !b.remote)?.upstream;
      if (upstream) {
        const { remote } = splitUpstreamRef(upstream, remotes.map(r => r.name));
        if (remote) return remote;
      }
    } catch { /* fall back to origin */ }
    return 'origin';
  }

  /**
   * Answer a conflict prediction request. A prediction is advisory: when it
   * fails the modal says it could not check, instead of an error toast (or
   * no answer, which would leave the modal checking forever).
   */
  async postConflictPrediction(requestId: string | undefined, predict: () => Promise<ConflictPrediction>): Promise<void> {
    let result: ConflictPrediction;
    try {
      result = await predict();
    } catch (err) {
      console.warn('Git Graph+: conflict prediction failed:', err instanceof Error ? err.message : err);
      result = { hasConflict: false, files: [], unknown: true };
    }
    this.post({ type: 'conflictPrediction', payload: { ...result, requestId } });
  }

  /** Tell the webview an operation succeeded (closes its modal / progress). */
  postOperationComplete(operation: string): void {
    this.post({ type: 'operationComplete', payload: { operation, success: true } });
  }

  /** The ref data a branchData message carries, fetched in parallel. */
  async fetchBranchData(): Promise<BranchData> {
    const [head, branches, tags, remotes, stashes, worktrees] = await Promise.all([
      this.gitService.head(),
      this.gitService.branches(),
      this.gitService.tags(),
      this.gitService.remotes(),
      this.gitService.stashList(),
      this.gitService.worktreeList(),
    ]);
    return { head, branches, tags, remotes, stashes, worktrees };
  }

  /**
   * Apply the dirty-tree choice made before switching the working tree:
   * stash the local changes (they stay in the stash) and/or clean untracked
   * files.
   */
  async setAsideLocalChanges(
    choice: { stash?: boolean; stashUntracked?: boolean; clean?: boolean },
    stashMessage = 'Auto-stash before checkout',
  ): Promise<void> {
    if (choice.stash) await this.gitService.stashSave(stashMessage, choice.stashUntracked);
    if (choice.clean) await this.gitService.clean();
  }

  /** A full commit hash shortened like git's `%h`; branch and tag names (and
   *  already-short hashes) are returned as they are. */
  async abbrev(ref: string): Promise<string> {
    return /^[0-9a-f]{40}$/i.test(ref) ? this.gitService.shortHash(ref) : ref;
  }

  private postRevealCommit(hash: string): void {
    this.post({ type: 'revealCommit', payload: { hash, detailsTab: 'changes' } });
  }

  processPendingReveal(): void {
    if (MainPanel.pendingReveal) {
      const hash = MainPanel.pendingReveal;
      MainPanel.pendingReveal = null;
      this.postRevealCommit(hash);
    }
  }

  public processPendingModal(): void {
    if (MainPanel.pendingModal) {
      const payload = MainPanel.pendingModal;
      MainPanel.pendingModal = null;
      this.post({ type: 'showModal', payload });
    }
  }

  /** Every setting the webview mirrors; sent on creation and when it reports ready. */
  postInitialSettings(): void {
    // The html already carries the locale for the first paint; this also delivers homeDir.
    const locale = MainPanel.resolveLocale();
    const homeDir = process.env.HOME || process.env.USERPROFILE || '';
    this.post({ type: 'setLocale', payload: { locale, homeDir } });
    this.post({ type: 'setDefaults', payload: readModalDefaults() });
    this.post({ type: 'setBadgeBarThickness', payload: { width: readBranchBadgeBarWidth() } });
    this.post({ type: 'setGraphColors', payload: { colors: readGraphColors() } });
    this.post({ type: 'setLoadMoreCount', payload: { count: readLoadMoreCommitCount() } });
    this.post({ type: 'setGraphStyle', payload: { style: readGraphStyle() } });
    this.post({ type: 'setAutoLoadHistory', payload: { enabled: readAutoLoadHistory() } });
    this.post({ type: 'setCommitDetailsDefaultTab', payload: { tab: readCommitDetailsDefaultTab() } });
    this.post({ type: 'setShowReflogCommits', payload: { enabled: readShowReflogCommits() } });
    this.post({ type: 'setShowSignatureStatus', payload: { enabled: readShowSignatureStatus() } });
    this.post({ type: 'setRenderMarkdownInGraph', payload: { enabled: readRenderMarkdownInGraph() } });
    this.post({ type: 'setDoubleClickCheckout', payload: readDoubleClickCheckout() });
    this.post({ type: 'setAvatarMode', payload: { mode: readAvatarMode() } });
    this.post({ type: 'setDateFormat', payload: readDateFormat() });
    this.post({ type: 'setInteractiveRebaseMode', payload: { mode: readInteractiveRebaseMode() } });
    this.post({ type: 'setUiPrefs', payload: MainPanel.readUiPrefs() });
    this.postTreeSettings();
    void this.postFileIconTheme().catch(err => console.warn('Git Graph+: file icon theme load failed:', err));
    void this.postSyntaxTheme().catch(err => console.warn('Git Graph+: syntax theme load failed:', err));
    void this.postCommitLinkRules();
  }

  /** The graph filters a previous panel saved; the first getLog applies them. */
  savedFilters(): { remote: string[] | undefined; branches: string[] | undefined } {
    return { remote: MainPanel.savedRemoteFilter, branches: MainPanel.savedBranchFilter };
  }

  /** A Gravatar (or the cached miss) for `email`, as a data URI. */
  fetchOnlineAvatar(email: string): Promise<string | null> {
    return MainPanel.getAvatarCache().get(email);
  }

  /** Merge changed diff/file-list view preferences into the saved ones. */
  saveUiPrefs(change: Partial<ReturnType<typeof MainPanel.readUiPrefs>>): void {
    void MainPanel.globalState?.update('gitGraphPlus.uiPrefs', { ...MainPanel.readUiPrefs(), ...change });
  }

  private async handleMessage(message: WebviewMessage): Promise<void> {
    try {
      // Narrowed per message type in the table; TypeScript can't relate the
      // looked-up handler to this message's type, hence the cast.
      const handler = MESSAGE_HANDLERS[message.type] as (ctx: PanelContext, message: WebviewMessage) => Promise<void> | void;
      await handler(this, message);
    } catch (err: unknown) {
      await this.handleOperationError(err, message);
    }
  }

  /** Report a failed message handler: a non-repo, an auth failure (with a
   *  hint), a merge/rebase conflict (opens the conflict UI) or a plain error. */
  private async handleOperationError(err: unknown, message: WebviewMessage): Promise<void> {
    const errorMessage = errorMessageOf(err);

    // Detect non-git-repo errors early to avoid unnecessary follow-up git calls
    if (err instanceof GitError && /not a git repository/.test(err.stderr)) {
      this.post({ type: 'notGitRepo' });
      return;
    }

    // Authentication failures get a hint for the remote's transport.
    if (err instanceof GitError && isAuthFailure(err.stderr)) {
      await this.showAuthFailure(err, message);
      return;
    }

    // Check if this is a merge/rebase conflict
    const conflictFiles = await this.gitService.getConflictFiles();
    if (conflictFiles.length > 0) {
      this.allConflictFiles = conflictFiles;
      const opState = await this.gitService.getOperationState();
      this.post({
        type: 'conflictData',
        payload: { operation: (opState.type === 'squash' ? 'merge' : opState.type) ?? 'merge', files: conflictFiles.map(f => ({ path: f, resolved: false })) },
      });
      // If we entered the catch with an existing conflict (e.g. stageFile / refreshConflicts
      // failed while in a paused merge, or an abort failed), still surface the underlying
      // error — otherwise the failure is invisible because the conflict UI just re-renders
      // unchanged.
      if (message.type === 'stageFile' || message.type === 'refreshConflicts' || message.type === 'abortOperation') {
        this.post({
          type: 'error',
          payload: { message: errorMessage, source: message.type },
        });
      }
      // Focus the Source Control sidebar so the user can resolve conflicts
      vscode.commands.executeCommand('workbench.view.scm');
      await this.refreshAll();
    } else {
      this.post({
        type: 'error',
        payload: { message: errorMessage, source: message.type },
      });
    }
  }

  /** Explain an authentication failure with a fix for the remote's transport
   *  (SSH key or HTTPS credential helper) and offer a terminal. */
  private async showAuthFailure(err: GitError, message: WebviewMessage): Promise<void> {
    let remoteUrl = '';
    try {
      remoteUrl = await this.gitService.getRemoteUrl(await this.remoteOfFailedOp(message));
    } catch { /* ignore */ }

    const transport = transportFromRemoteUrl(remoteUrl);

    let msg: string;
    let hint: string;
    if (transport === 'ssh') {
      msg = t('authFailedSsh');
      hint = 'ssh-add ~/.ssh/id_ed25519  (or your key path)';
    } else if (transport === 'https') {
      msg = t('authFailedHttps');
      hint = 'gh auth login  (or reconfigure your credential helper)';
    } else {
      msg = t('authRequired');
      hint = '';
    }

    const detail = err.stderr.trim().split('\n')[0];
    this.post({ type: 'error', payload: { message: msg } });

    const action = await vscode.window.showErrorMessage(
      `${msg}${hint ? `\n→ ${hint}` : ''}`,
      { detail, modal: false },
      t('openTerminal'),
      t('showError'),
    );
    if (action === t('openTerminal')) {
      vscode.commands.executeCommand('workbench.action.terminal.new');
    } else if (action === t('showError')) {
      vscode.window.showErrorMessage(err.stderr.trim());
    }
  }

  /** See {@link toGitUri}. */
  private toGitUri(fullPath: string, ref: string): vscode.Uri {
    return toGitUri(fullPath, ref);
  }

  /**
   * Build a `git:` diff URI for `file` at `ref`, falling back to the empty tree
   * when the file doesn't exist there. A file added or deleted across a diff is
   * absent on one side; the built-in git content provider renders a missing
   * file as empty content *only* for the empty-tree ref and throws
   * `FileNotFound` (surfaced as "cannot open editor, file not found") for any
   * other ref. `ref === ''` is the index.
   */
  private async toGitDiffUri(fullPath: string, file: string, ref: string): Promise<vscode.Uri> {
    const usableRef = (await this.gitService.fileExistsAtRef(ref, file))
      ? ref
      : await this.gitService.getEmptyTreeRef();
    return this.toGitUri(fullPath, usableRef);
  }

  /** The working-tree file URI, or an empty `git:` URI when the file is gone
   *  from disk (e.g. an unstaged deletion) so the diff renders it as removed. */
  private async workingTreeDiffUri(fullPath: string): Promise<vscode.Uri> {
    try {
      await access(fullPath);
      return vscode.Uri.file(fullPath);
    } catch {
      return this.toGitUri(fullPath, await this.gitService.getEmptyTreeRef());
    }
  }

  /**
   * Open a repo file in the editor (#122). The working-tree copy is preferred;
   * when it is gone (deleted or renamed since `ref`, or `ref` is on another
   * branch) fall back to a read-only `git:` view of the file at `ref`, or at
   * its parent when `ref` itself deleted the file.
   */
  async openFileInEditor(file: string, ref?: string): Promise<void> {
    const fullPath = this.resolveRepoRelativePath(file, 'openFile');
    let uri: vscode.Uri | undefined;
    try {
      await access(fullPath);
      uri = vscode.Uri.file(fullPath);
    } catch {
      if (ref) {
        if (await this.gitService.fileExistsAtRef(ref, file)) {
          uri = this.toGitUri(fullPath, ref);
        } else {
          const parentRef = await this.gitService.resolveDiffBaseRef(ref);
          if (await this.gitService.fileExistsAtRef(parentRef, file)) {
            uri = this.toGitUri(fullPath, parentRef);
          }
        }
      }
    }
    if (!uri) {
      vscode.window.showWarningMessage(t('fileNotFoundToOpen', file));
      return;
    }
    // `vscode.open` (not showTextDocument) so binary files such as images open
    // in their default editor instead of failing as "binary, cannot be opened
    // as text".
    await vscode.commands.executeCommand('vscode.open', uri, { preview: false });
  }

  async openDiffInEditor(
    file: string,
    staged?: boolean,
    commitHash?: string,
  ): Promise<void> {
    // Validate that the webview-supplied path stays inside the repo before
    // we feed it to vscode.diff / build URIs. resolveRepoRelativePath throws
    // on traversal (`../etc/passwd`) and absolute paths.
    const fullPath = this.resolveRepoRelativePath(file, 'openDiff');

    if (commitHash) {
      // Commit diff: parent vs commit. Resolve the parent to a full SHA — the
      // `<sha>~1` shorthand isn't understood by markdown-diff tooling (#51).
      const parentRef = await this.gitService.resolveDiffBaseRef(commitHash);
      const leftUri = await this.toGitDiffUri(fullPath, file, parentRef);
      const rightUri = await this.toGitDiffUri(fullPath, file, commitHash);
      const title = `${file} (${await this.abbrev(commitHash)})`;
      await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title);
    } else if (staged) {
      // Staged diff: HEAD vs index.
      const leftUri = await this.toGitDiffUri(fullPath, file, 'HEAD');
      const rightUri = await this.toGitDiffUri(fullPath, file, '');
      await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, `${file} (Staged)`);
    } else {
      // Unstaged diff: index vs working tree.
      const leftUri = await this.toGitDiffUri(fullPath, file, '');
      const rightUri = await this.workingTreeDiffUri(fullPath);
      await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, `${file} (Working Tree)`);
    }
  }

  async openCompareDiffInEditor(file: string, ref1: string, ref2: string): Promise<void> {
    // Same validation as openDiffInEditor — the path must stay inside the repo
    // before being embedded in the diff editor and the content-provider URI.
    const fullPath = this.resolveRepoRelativePath(file, 'openCompareDiff');
    // ref1 = 'working' means compare ref2 against working tree
    if (ref1 === 'working' || ref2 === 'working') {
      const commitRef = ref1 === 'working' ? ref2 : ref1;
      const commitUri = await this.toGitDiffUri(fullPath, file, commitRef);
      const workingUri = await this.workingTreeDiffUri(fullPath);
      await vscode.commands.executeCommand('vscode.diff', commitUri, workingUri, `${file} (${await this.abbrev(commitRef)} ↔ Working Tree)`);
    } else {
      const leftUri = await this.toGitDiffUri(fullPath, file, ref1);
      const rightUri = await this.toGitDiffUri(fullPath, file, ref2);
      const label1 = await this.abbrev(ref1);
      const label2 = await this.abbrev(ref2);
      await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, `${file} (${label1} ↔ ${label2})`);
    }
  }

  private refreshing = false;
  private refreshQueued = false;
  // Scope of a refresh coalesced while another was in flight. 'full' wins over
  // 'status' so a branch/ref change never gets downgraded to a log-only update.
  private queuedScope: 'full' | 'status' = 'status';

  restoreGraphState(): void {
    if (this.graphStateRestored) return;
    this.graphStateRestored = true;
    this.simplifyGraph = MainPanel.savedSimplifyGraph;
    this.collapsedMerges = new Set(MainPanel.savedCollapsedMerges);
  }

  /**
   * Build a normal (unpinned) logData payload: remember the raw log, then apply
   * the graph view filters. Reads the view state when called, i.e. after the
   * log's await, so a response that lands after a toggle still renders with
   * the toggle applied.
   */
  buildLogPayload(
    commits: Commit[],
    branches: BranchInfo[],
    hasMore: boolean,
    remoteFilter: string[] | undefined,
    branchFilter: string[] | undefined,
    limit: number,
    viewOnly = false,
  ): CommitGraphData {
    this.rawLog = { commits, branches, hasMore, remoteFilter, branchFilter, limit };
    const filtered = applyGraphFilters(commits, { collapsed: this.collapsedMerges, simplify: this.simplifyGraph });
    let layout: FullGraphData;
    if (filtered.commits.length === 0) {
      layout = { paths: [], links: [], dots: [], commitLeftMargin: [] };
    } else if (filtered.commits === commits && this.fullGraphCache?.raw === commits) {
      layout = this.fullGraphCache.data;
    } else {
      layout = buildFullGraph(filtered.commits, branches, this.makeBranchColorResolver(), {
        foldState: filtered.foldState,
      });
      if (filtered.commits === commits) this.fullGraphCache = { raw: commits, data: layout };
    }
    // The graph is laid out from the rewired parents, but the webview gets
    // every commit's real parents (squash, rebase base and details rely on
    // them); the rewired ones go separately for topology walks.
    let visibleCommits = filtered.commits;
    let graphParents: Record<string, string[]> | undefined;
    if (filtered.commits !== commits) {
      const rawByHash = new Map(commits.map(c => [c.hash, c] as const));
      visibleCommits = filtered.commits.map(c => {
        const real = rawByHash.get(c.hash)!;
        if (real !== c) (graphParents ??= {})[c.hash] = c.parents;
        return real;
      });
    }
    const payload: CommitGraphData = {
      commits: visibleCommits,
      hasMore,
      // The window size of the request that loaded this log, not a newer
      // in-flight Load more's (a toggle can re-post while one is running).
      currentLimit: limit,
      paths: layout.paths,
      links: layout.links,
      dots: layout.dots,
      commitLeftMargin: layout.commitLeftMargin,
      remoteFilter,
      branches: branchFilter,
      simplifyGraph: this.simplifyGraph,
    };
    if (filtered.collapsedCount.size > 0) payload.collapsedCount = Object.fromEntries(filtered.collapsedCount);
    if (filtered.simplifiedCount.size > 0) payload.simplifiedCount = Object.fromEntries(filtered.simplifiedCount);
    if (filtered.hiddenBy.size > 0) payload.hiddenHashes = [...filtered.hiddenBy.keys()];
    if (graphParents) payload.graphParents = graphParents;
    if (viewOnly) payload.viewOnly = true;
    return payload;
  }

  /** Re-render the last log with the current view state (no git call). */
  postFilteredLog(): void {
    const raw = this.rawLog;
    if (!raw) return;
    this.post({
      type: 'logData',
      payload: this.buildLogPayload(raw.commits, raw.branches, raw.hasMore, raw.remoteFilter, raw.branchFilter, raw.limit, true),
    });
  }

  /** Expand folds (outermost first) and/or turn Simplify off until `hash` shows. */
  unhide(hash: string): void {
    const raw = this.rawLog;
    if (!raw) return;
    for (let guard = this.collapsedMerges.size + 1; guard >= 0; guard--) {
      const by = applyGraphFilters(raw.commits, { collapsed: this.collapsedMerges, simplify: this.simplifyGraph }).hiddenBy.get(hash);
      if (by === undefined) return;
      if (by === SIMPLIFIED) this.simplifyGraph = false;
      else this.collapsedMerges.delete(by);
    }
  }

  /**
   * @param scope 'full' (default) reloads the graph plus all ref data
   *   (branches/tags/remotes/stashes/worktrees) and the sidebar. 'status' is a
   *   working-tree/index edit: refs are unchanged, so it reloads only the log
   *   (for the uncommitted summary row) — skipping four git spawns and the
   *   sidebar refresh — and sends a logData message that leaves branchData as-is.
   */
  async refreshAll(scope: 'full' | 'status' = 'full'): Promise<void> {
    if (this.refreshing) {
      this.refreshQueued = true;
      if (scope === 'full') this.queuedScope = 'full';
      return;
    }
    this.refreshing = true;
    this.refreshQueued = false;
    const repoGeneration = this.repoGeneration;
    // Watcher events caused by the same git operation that triggered this refresh
    // would arrive ~immediately after; absorb them so they don't fire a second pass.
    this.fileWatcher.suppress();
    try {
      const sortOrder = readGraphSortOrder();
      const refreshLimit = this.currentLimit || readInitialCommitCount();
      // Until the webview's first getLog establishes this session's filter,
      // mirror the saved filter that getLog will apply (same logic as the
      // getLog handler). Otherwise an early refresh — triggered by the file
      // watcher, a repo auto-switch, or a config change before that first
      // getLog — renders the full *unfiltered* graph (all branches/remotes),
      // which the filtered getLog then corrects: a visible flash of a tangled,
      // repo-unrelated "demo"-looking graph.
      const remoteFilter = this.isFirstGetLog ? MainPanel.savedRemoteFilter : this.currentRemoteFilter;
      const branchFilter = this.isFirstGetLog ? MainPanel.savedBranchFilter : this.currentBranchFilter;
      const logArgs = { limit: refreshLimit + 1, sortOrder, remoteFilter, branches: branchFilter, includeReflog: readShowReflogCommits() };

      const buildLogData = (allFetched: Awaited<ReturnType<typeof this.gitService.log>>, branches: Awaited<ReturnType<typeof this.gitService.branches>>) => {
        const hasMore = allFetched.length > refreshLimit;
        const allCommits = hasMore ? allFetched.slice(0, refreshLimit) : allFetched;
        // Until the first getLog, mirror the graph view state it will restore.
        if (this.isFirstGetLog) this.restoreGraphState();
        return this.buildLogPayload(allCommits, branches, hasMore, remoteFilter, branchFilter, this.currentLimit);
      };

      const raw = this.rawLog;
      const sameFilter = (a: string[] | undefined, b: string[] | undefined) =>
        JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
      if (
        scope === 'status' && raw && !this.isFirstGetLog
        && raw.limit === this.currentLimit
        && sameFilter(raw.remoteFilter, remoteFilter) && sameFilter(raw.branchFilter, branchFilter)
      ) {
        // A working-tree/index edit can't move any commit or ref: only the
        // "Uncommitted changes" row can appear, disappear or change its count.
        // Swap that row into the last loaded log instead of re-running a
        // `git log` over the whole loaded window on every save.
        const row = await this.gitService.uncommittedRow();
        if (repoGeneration !== this.repoGeneration || this.rawLog !== raw) return;
        const real = raw.commits[0]?.hash === 'UNCOMMITTED' ? raw.commits.slice(1) : raw.commits;
        const commits = row ? [row, ...real] : real;
        this.post({
          type: 'logData',
          payload: this.buildLogPayload(commits, raw.branches, raw.hasMore, raw.remoteFilter, raw.branchFilter, raw.limit),
        });
      } else if (scope === 'status') {
        // branches is still needed to colour the graph, but the rest of the ref
        // data and the sidebar can't have changed from a working-tree edit.
        const [allFetched, branches] = await Promise.all([
          this.gitService.log(logArgs),
          this.gitService.branches(),
        ]);
        if (repoGeneration !== this.repoGeneration) return;
        this.post({ type: 'logData', payload: buildLogData(allFetched, branches) });
      } else {
        const [allFetched, branchData, bisect] = await Promise.all([
          this.gitService.log(logArgs),
          this.fetchBranchData(),
          this.gitService.bisectStatus().catch(() => null),
        ]);
        if (repoGeneration !== this.repoGeneration) return;
        // Send as single combined message to ensure atomic update
        this.post({
          type: 'fullRefresh',
          payload: {
            logData: buildLogData(allFetched, branchData.branches),
            branchData,
          },
        });
        // A bisect started, advanced or reset in a terminal moves HEAD, which
        // lands here: keep the banner in step with the repository.
        this.post({ type: 'bisectState', payload: { message: bisect } });
        MainPanel.onSidebarRefresh?.();
      }
    } catch (err) {
      console.warn('Git Graph+: refresh failed:', err instanceof Error ? err.message : err);
      if (repoGeneration === this.repoGeneration && err instanceof GitError && /not a git repository/.test(err.stderr)) {
        try { this.post({ type: 'notGitRepo' }); } catch { /* panel disposed */ }
      }
    } finally {
      this.refreshing = false;
      if (this.refreshQueued) {
        this.refreshQueued = false;
        const next = this.queuedScope;
        this.queuedScope = 'status';
        void this.refreshAll(next);
      }
    }
  }

  /**
   * Write or refresh the commit-graph file in the background (see
   * GitService.ensureCommitGraph): on open, on repo switch, and after a fetch
   * or pull brought in new commits. Fire-and-forget; it never surfaces an error.
   */
  maybeWriteCommitGraph(): void {
    if (!readAutoWriteCommitGraph()) return;
    void this.gitService.ensureCommitGraph().catch(() => {});
  }

  private repoListPending: Promise<void> | null = null;
  private repoListForceQueued = false;

  public sendRepoList(forceDiscovery = false): Promise<void> {
    // Deduplicate concurrent calls
    if (this.repoListPending) {
      if (!forceDiscovery) {
        return this.repoListPending;
      }
      this.repoListForceQueued = true;
      return this.repoListPending.then(() => {
        if (!this.repoListForceQueued) return;
        this.repoListForceQueued = false;
        return this.sendRepoList(true);
      });
    }

    this.repoListPending = this.doSendRepoList(forceDiscovery).finally(() => { this.repoListPending = null; });
    return this.repoListPending;
  }

  private async doSendRepoList(forceDiscovery = false): Promise<void> {
    try {
      if (forceDiscovery) {
        RepoDiscoveryService.clearCache();
      }
      const workspacePaths = new Set<string>();
      for (const f of vscode.workspace.workspaceFolders ?? []) {
        workspacePaths.add(f.uri.fsPath);
      }
      for (const repoPath of await this.getVsCodeGitRepoPaths()) {
        workspacePaths.add(repoPath);
      }
      workspacePaths.add(this.repoPath);
      const discovered = await RepoDiscoveryService.discoverRepos([...workspacePaths]);
      // Canonicalize every path to VS Code's fsPath so the repo list and the
      // active path share one format. `git rev-parse --show-toplevel` returns
      // forward slashes (and a lowercase drive on Windows) while VS Code paths
      // use backslashes; without this the membership check below — and the
      // webview's dropdown lookup — fail to match and fall back to repos[0].
      // See issue #30.
      const repos = discovered.map(r => ({ ...r, path: vscode.Uri.file(r.path).fsPath }));
      this.cachedRepos = repos;

      let active = vscode.Uri.file(this.repoPath).fsPath;
      this.repoPath = active;
      if (repos.length > 0 && !repos.some(r => samePath(r.path, active))) {
        // Current path is not a repo, switch to the first discovered one
        active = repos[0].path;
        this.swapRepo(active);

        // Full refresh of the graph
        this.refreshAll();
      }

      this.post({
        type: 'repoList',
        payload: { repos, active },
      });
    } catch {
      // ignore
    }
  }

  private async onRepoChanged(what: string): Promise<void> {
    this.post({
      type: 'repoChanged',
      payload: { what },
    });

    if (shouldRefreshGraph(what)) {
      // A pure working-tree/index edit ('status') only affects the log's
      // uncommitted row — refs, remotes and the sidebar are untouched — so do a
      // log-only partial refresh. 'unknown' stays full to be safe.
      await this.refreshAll(what === 'status' ? 'status' : 'full');
    }
    // Commit-link rules derive from the remote URL, which a working-tree edit
    // can't change; only re-derive on ref/config-level changes.
    if (what !== 'status') void this.postCommitLinkRules();

    // Skip the conflict + operation state probe (2 git subprocess spawns)
    // when we already know no operation is in progress: nothing in memory
    // says we have unresolved conflicts, and none of the on-disk markers
    // (MERGE_HEAD / REBASE_HEAD / CHERRY_PICK_HEAD / REVERT_HEAD) exist.
    // For pure working-tree edits the watcher fires often; this avoids
    // spawning two git processes for every keystroke.
    if (this.allConflictFiles.length === 0) {
      // For linked worktrees, `.git` is a *file* and these markers live in
      // the worktree's resolved gitdir. Using `<repo>/.git/MERGE_HEAD`
      // unconditionally would suppress the conflict UI inside a worktree
      // even when a real merge / rebase is in progress.
      const gitDir = resolveGitDirs(this.repoPath).gitDir;
      const markers = ['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'];
      const anyMarker = (await Promise.all(markers.map(m =>
        access(path.join(gitDir, m)).then(() => true).catch(() => false),
      ))).some(Boolean);
      if (!anyMarker) return;
    }

    // Detect conflict state (from external terminal operations or index changes)
    const conflictFiles = await this.gitService.getConflictFiles();
    const opState = await this.gitService.getOperationState();

    if (conflictFiles.length > 0 && opState.type) {
      // New or updated conflict (merge/rebase started externally or in-progress)
      if (this.allConflictFiles.length === 0) {
        this.allConflictFiles = conflictFiles;
      }
      const conflictSet = new Set(conflictFiles);
      this.post({
        type: 'conflictData',
        payload: {
          operation: opState.type,
          files: this.allConflictFiles.map(f => ({ path: f, resolved: !conflictSet.has(f) })),
        },
      });
    } else if (conflictFiles.length === 0 && opState.type === 'rebase') {
      // Same worktree concern as the marker check above — rebase-merge state
      // lives in the per-worktree gitdir.
      const gitDir = resolveGitDirs(this.repoPath).gitDir;
      const stoppedShaPath = path.join(gitDir, 'rebase-merge', 'stopped-sha');
      const editPaused = await access(stoppedShaPath).then(() => true).catch(() => false);
      if (editPaused) {
        this.post({
          type: 'operationPaused',
          payload: { operation: 'rebase' },
        });
      }
    } else if (this.allConflictFiles.length > 0 && !opState.type) {
      // Operation was completed or aborted externally - notify webview to dismiss conflict UI
      this.allConflictFiles = [];
      this.postOperationComplete('merge');
    }
  }

  /** gitGraphPlus.locale, with 'auto' following VS Code's display language. */
  private static resolveLocale(): string {
    const localeSetting = readLocaleSetting();
    return localeSetting === 'auto' ? (vscode.env.language || 'en') : localeSetting;
  }

  private getHtmlForWebview(webview: vscode.Webview): string {
    const distUri = vscode.Uri.joinPath(this.extensionUri, 'webview-ui', 'dist');
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'main.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'main.css'));
    const codiconUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'node_modules', '@vscode', 'codicons', 'dist', 'codicon.css')
    );

    const nonce = getNonce();
    // Carry the locale in the html so the webview renders its first frame in
    // the right language instead of flashing English until setLocale arrives.
    const htmlLang = MainPanel.resolveLocale().replace(/[^A-Za-z0-9_-]/g, '') || 'en';

    return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${webviewCsp(webview.cspSource, nonce)}">
  <link rel="stylesheet" href="${codiconUri}">
  <link rel="stylesheet" href="${styleUri}">
  <title>Git Graph+</title>
</head>
<body>
  <div id="app"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  private dispose(): void {
    this.disposed = true;
    MainPanel.savedRemoteFilter = this.currentRemoteFilter;
    MainPanel.savedBranchFilter = this.currentBranchFilter;
    MainPanel.savedSimplifyGraph = this.simplifyGraph;
    MainPanel.savedCollapsedMerges = [...this.collapsedMerges];
    // Drop any modal request that was queued for this panel but never delivered
    // (panel closed before the webview was ready). A fresh panel opened later
    // for an unrelated reason should not surface a stale modal.
    MainPanel.pendingModal = null;
    MainPanel.currentPanel = undefined;
    this.panel.dispose();
    while (this.disposables.length) {
      const disposable = this.disposables.pop();
      if (disposable) {
        disposable.dispose();
      }
    }
  }
}

function getNonce(): string {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
