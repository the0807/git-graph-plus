import * as vscode from 'vscode';
import * as path from 'path';
import { readFile, access } from 'fs/promises';
import { GitService, GitError } from '../git/git-service';
import { formatGitError, isAuthFailure, transportFromRemoteUrl } from '../git/git-error-formatter';
import { splitUpstreamRef } from '../git/git-parser';
import { samePath } from '../utils/path';
import { readTimeoutMs, readInitialCommitCount, readLoadMoreCommitCount, readAutoLoadHistory, readInteractiveRebaseMode, readShowReflogCommits, readShowSignatureStatus, readRenderMarkdownInGraph, readDoubleClickCheckout, readAvatarMode, readDateFormat, readCommitDetailsDefaultTab, readDiffEncoding, readGraphStyle, readAutoWriteCommitGraph } from '../utils/config';
import { buildClassicRebaseCommand } from '../git/classic-rebase';
import { buildFullGraph, type FullGraphData } from '../git/git-graph-builder';
import { applyGraphFilters, expandableMerges, SIMPLIFIED } from '../git/commit-filter';
import type { BranchInfo, Commit, CommitGraphData } from '../git/types';
import { compileBranchColorRules, makeBranchColorResolver } from '../git/branch-color-resolver';
import { resolveGraphColors } from '../git/graph-colors';
import { triggerVSCodeGitAuth } from '../git/vscode-git-bridge';
import { FileWatcher } from '../services/file-watcher';
import { AvatarCache, AVATAR_SIZE } from '../services/avatar-cache';
import { localAvatar } from '../services/local-avatar';
import { resolveGitDirs, shouldRefreshGraph } from '../services/file-watcher-helpers';
import { RepoDiscoveryService, RepoInfo } from '../services/repo-discovery';
import type { WebviewMessage, ExtensionMessage, ModalDefaults, ShowModalPayload } from '../utils/message-bus';
import { resolveCommitLinkRules, type LinkRule } from '../git/commit-link-rules';
import { openRemoteInBrowser } from '../utils/open-remote';
import {
  resolveRepoRelativePath as resolveRepoRelativePathUtil,
  assertSafeArgPath as assertSafeArgPathUtil,
} from '../utils/path-validation';
import { SequenceGuard } from '../utils/sequence-guard';
import { loadFileIconTheme } from '../services/file-icon-theme';
import { buildLanguageMaps, type FileIconTheme } from '../utils/icon-theme';
import { findColorTheme, loadColorTheme } from '../utils/color-theme';
import { collectGrammars, loadGrammarBundle, type GrammarContribution } from '../utils/grammars';
import { resolveDefaultWorktreePath } from '../utils/worktree-path';
import { t } from '../utils/l10n';
import { webviewCsp } from '../utils/webview-csp';
import { toGitUri } from '../utils/git-uri';
import { openStashInMultiDiff } from '../utils/stash-multi-diff';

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

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private repoPath: string;
  private gitService: GitService;
  private fileWatcher: FileWatcher;
  private disposables: vscode.Disposable[] = [];
  private allConflictFiles: string[] = [];
  private currentLimit = 1000;
  private currentRemoteFilter: string[] | undefined = undefined;
  private currentBranchFilter: string[] | undefined = undefined;
  private isFirstGetLog = true;
  private graphStateRestored = false;
  private simplifyGraph = false;
  private collapsedMerges = new Set<string>();
  /** Last normal (unpinned) log, so view toggles re-render without git log. */
  private rawLog: { commits: Commit[]; branches: BranchInfo[]; hasMore: boolean; remoteFilter: string[] | undefined; branchFilter: string[] | undefined; limit: number } | null = null;
  /** Layout of the unfiltered rawLog, reused when every view filter is off. */
  private fullGraphCache: { raw: Commit[]; data: FullGraphData } | null = null;
  private logSequence = new SequenceGuard();
  private searchSequence = new SequenceGuard();
  private reflogSequence = new SequenceGuard();
  private statsSequence = new SequenceGuard();
  private repoGeneration = 0;
  // Two independent guards: selecting a commit (loads its file list) and
  // selecting a file (loads that file's diff) are different axes, so a file
  // request must not invalidate a pending commit-files request and vice versa.
  // getFileDiff and getUncommittedFileDiff share `fileDiffSequence` because
  // both deliver `fileDiffData` to the same panel — a newer file selection
  // should supersede an older one regardless of committed/uncommitted source.
  private commitFilesSequence = new SequenceGuard();
  private fileDiffSequence = new SequenceGuard();
  private multiCommitSectionsSequence = new SequenceGuard();
  private cachedRepos: RepoInfo[] = [];
  private disposed = false;
  public static onSidebarRefresh: (() => void) | null = null;
  public static onRepoChange: ((repoPath: string) => void) | null = null;

  /** Safe postMessage: drops messages after disposal and swallows the throw
   *  that VS Code raises if the underlying webview has gone away. Use this
   *  in every async path that may resolve after the user closes the panel. */
  private post(msg: ExtensionMessage): void {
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
  private async postLfsData(): Promise<void> {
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

  private resolveRepoRelativePath(rel: unknown, op: string): string {
    return resolveRepoRelativePathUtil(this.repoPath, rel, op);
  }

  private assertSafeArgPath(p: unknown, op: string): string {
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

  private readModalDefaults(): ModalDefaults {
    const cfg = vscode.workspace.getConfiguration('gitGraphPlus');
    const g = <T>(key: string, fallback: T): T => cfg.get<T>(`defaults.${key}`, fallback);
    return {
      push: { force: g('push.force', 'none'), setUpstream: g('push.setUpstream', true), allTags: g('push.allTags', false) },
      pull: { rebase: g('pull.rebase', true), stash: g('pull.stash', false) },
      fetch: { allRemotes: g('fetch.allRemotes', false) },
      merge: { mode: g('merge.mode', 'default'), pushAfter: g('merge.pushAfter', false), deleteSource: g('merge.deleteSource', false) },
      rebase: { autostash: g('rebase.autostash', false), pushAfter: g('rebase.pushAfter', false) },
      amend: { keepMessage: g('amend.keepMessage', true), resetDate: g('amend.resetDate', false), resetAuthor: g('amend.resetAuthor', false), only: g('amend.only', false), pushAfter: g('amend.pushAfter', false) },
      checkout: { dirty: g('checkout.dirty', 'keep') },
      checkoutRemote: { dirty: g('checkoutRemote.dirty', 'keep') },
      createBranch: { checkout: g('createBranch.checkout', true), publish: g('createBranch.publish', false) },
      createTag: { push: g('createTag.push', true) },
      cherryPick: { noCommit: g('cherryPick.noCommit', false), pushAfter: g('cherryPick.pushAfter', false) },
      revert: { noCommit: g('revert.noCommit', false), pushAfter: g('revert.pushAfter', false) },
      reset: { mode: g('reset.mode', 'mixed') },
      stashSave: { includeUntracked: g('stashSave.includeUntracked', true), keepIndex: g('stashSave.keepIndex', false) },
      deleteBranch: { force: g('deleteBranch.force', false), deleteRemote: g('deleteBranch.deleteRemote', false) },
      deleteTag: { deleteRemote: g('deleteTag.deleteRemote', false) },
      removeWorktree: { deleteBranch: g('removeWorktree.deleteBranch', false) },
    } as ModalDefaults;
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

  // Width (px) of the colored branch-badge bar, mapped from the user setting.
  private readBadgeBarWidth(): number {
    const level = vscode.workspace
      .getConfiguration('gitGraphPlus')
      .get<'thin' | 'medium' | 'thick'>('branchBadgeBarThickness', 'thin');
    return level === 'thick' ? 8 : level === 'medium' ? 6 : 4;
  }

  private makeBranchColorResolver(): (name: string) => string | undefined {
    const raw = vscode.workspace.getConfiguration('gitGraphPlus').get('branchColors');
    return makeBranchColorResolver(compileBranchColorRules(raw));
  }

  // Validated graph rail palette from the user setting (falls back to default).
  private readGraphColors(): string[] {
    const raw = vscode.workspace.getConfiguration('gitGraphPlus').get('graphColors');
    return resolveGraphColors(raw);
  }

  // Resolve commit-message link rules from settings + the origin remote URL.
  private async getCommitLinkRules(): Promise<LinkRule[]> {
    const cfg = vscode.workspace.getConfiguration('gitGraphPlus');
    const custom = cfg.get('commitMessageLinks');
    const autoDetect = cfg.get<boolean>('autoDetectRepoLinks', true);
    const forgeHosts = cfg.get('repoLinkHosts');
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
    this.fileWatcher.enabled = vscode.workspace.getConfiguration('gitGraphPlus').get<boolean>('autoRefresh', true);
    this.disposables.push(this.fileWatcher);

    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('gitGraphPlus.autoRefresh')) {
          this.fileWatcher.enabled = vscode.workspace.getConfiguration('gitGraphPlus').get<boolean>('autoRefresh', true);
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
          this.post({ type: 'setDefaults', payload: this.readModalDefaults() });
        }
        if (e.affectsConfiguration('gitGraphPlus.branchBadgeBarThickness')) {
          this.post({ type: 'setBadgeBarThickness', payload: { width: this.readBadgeBarWidth() } });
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
          this.post({ type: 'setGraphColors', payload: { colors: this.readGraphColors() } });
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
  private swapRepo(newPath: string): void {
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
    this.fileWatcher.enabled = vscode.workspace.getConfiguration('gitGraphPlus').get<boolean>('autoRefresh', true);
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

  private async postGrammar(requestId: string, languageId: string): Promise<void> {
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

  /** A full commit hash shortened like git's `%h`; branch and tag names (and
   *  already-short hashes) are returned as they are. */
  private async abbrev(ref: string): Promise<string> {
    return /^[0-9a-f]{40}$/i.test(ref) ? this.gitService.shortHash(ref) : ref;
  }

  private postRevealCommit(hash: string): void {
    this.post({ type: 'revealCommit', payload: { hash, detailsTab: 'changes' } });
  }

  private processPendingReveal(): void {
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
  private postInitialSettings(): void {
    // The html already carries the locale for the first paint; this also delivers homeDir.
    const locale = MainPanel.resolveLocale();
    const homeDir = process.env.HOME || process.env.USERPROFILE || '';
    this.post({ type: 'setLocale', payload: { locale, homeDir } });
    this.post({ type: 'setDefaults', payload: this.readModalDefaults() });
    this.post({ type: 'setBadgeBarThickness', payload: { width: this.readBadgeBarWidth() } });
    this.post({ type: 'setGraphColors', payload: { colors: this.readGraphColors() } });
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

  private async handleMessage(message: WebviewMessage): Promise<void> {
    try {
      switch (message.type) {
        case 'webviewReady':
          this.postInitialSettings();
          break;
        case 'getLog': {
          const cfg = vscode.workspace.getConfiguration('gitGraphPlus');
          const sortOrder = cfg.get<'author-date' | 'date' | 'topological'>('graphSortOrder', 'topological');
          const requestedLimit = message.payload.limit ?? readInitialCommitCount();
          this.currentLimit = requestedLimit;
          // On first load, apply saved filter if the webview didn't specify one.
          const effectiveFilter = this.isFirstGetLog && message.payload.remoteFilter === undefined
            ? MainPanel.savedRemoteFilter
            : message.payload.remoteFilter;
          const effectiveBranchFilter = this.isFirstGetLog && message.payload.branches === undefined
            ? MainPanel.savedBranchFilter
            : message.payload.branches;
          this.isFirstGetLog = false;
          this.restoreGraphState();
          this.currentRemoteFilter = effectiveFilter;
          this.currentBranchFilter = effectiveBranchFilter;
          const logPayload = { ...message.payload, remoteFilter: effectiveFilter, branches: effectiveBranchFilter, limit: requestedLimit + 1, sortOrder, includeReflog: readShowReflogCommits() };
          const seq = this.logSequence.issue();
          const [allFetched, logBranches] = await Promise.all([
            this.gitService.log(logPayload),
            this.gitService.branches(),
          ]);
          if (!this.logSequence.isCurrent(seq)) break;
          const hasMore = allFetched.length > requestedLimit;
          const commits = hasMore ? allFetched.slice(0, requestedLimit) : allFetched;
          this.post({
            type: 'logData',
            payload: this.buildLogPayload(commits, logBranches, hasMore, effectiveFilter, effectiveBranchFilter, requestedLimit),
          });
          break;
        }
        case 'setSimplifyGraph': {
          this.simplifyGraph = message.payload.enabled === true;
          this.postFilteredLog();
          break;
        }
        case 'setMergeCollapsed': {
          if (message.payload.collapsed) this.collapsedMerges.add(message.payload.hash);
          else this.collapsedMerges.delete(message.payload.hash);
          this.postFilteredLog();
          break;
        }
        case 'setAllMergesCollapsed': {
          this.collapsedMerges = message.payload.collapsed && this.rawLog
            ? expandableMerges(this.rawLog.commits)
            : new Set();
          this.postFilteredLog();
          break;
        }
        case 'revealHidden': {
          this.unhide(message.payload.hash);
          this.postFilteredLog();
          break;
        }
        case 'revealCommitInGraph': {
          // Reflog "Show in Graph" for a commit outside the loaded window
          // (older or dangling). Resolve the hash first so an unknown/stale
          // entry produces a clean error instead of a git failure, then walk
          // history from that commit alone and pin the resulting slice.
          const found = await this.gitService.searchByHash(message.payload.hash);
          if (!found) {
            this.post({ type: 'error', payload: { message: `Commit not found: ${message.payload.hash}` } });
            break;
          }
          // A stash isn't reachable from its own ancestry walk the way the graph
          // draws it, so pin from its base commit; insertStashRows then shows
          // the stash attached right above that base.
          const pinnedStash = (await this.gitService.stashList()).find(s => s.hash === found.hash);
          const pinnedStart = pinnedStash?.parentHash ?? found.hash;
          const pinnedLimit = readInitialCommitCount();
          const pinnedCfg = vscode.workspace.getConfiguration('gitGraphPlus');
          const pinnedOptions = {
            sortOrder: pinnedCfg.get<'author-date' | 'date' | 'topological'>('graphSortOrder', 'topological'),
          };
          // Share the log sequence guard: a normal getLog/refresh arriving
          // while this fetch is in flight supersedes the pinned response.
          const pinnedSeq = this.logSequence.issue();
          const [pinnedCommits, pinnedBranches] = await Promise.all([
            this.gitService.logPinnedCommit(pinnedStart, pinnedLimit, pinnedOptions),
            this.gitService.branches(),
          ]);
          if (!this.logSequence.isCurrent(pinnedSeq)) break;
          const pinnedColorResolver = this.makeBranchColorResolver();
          const pinnedGraph = pinnedCommits.length > 0
            ? buildFullGraph(pinnedCommits, pinnedBranches, pinnedColorResolver)
            : { paths: [], links: [], dots: [], commitLeftMargin: [] };
          this.post({
            type: 'logData',
            payload: {
              commits: pinnedCommits,
              hasMore: false,
              // Keep the normal graph's window size, not the slice's: Clear
              // reloads with this limit, so history the user had loaded with
              // "Load more" comes back instead of resetting to the default.
              currentLimit: this.currentLimit || pinnedLimit,
              // The webview renders from paths/links/dots; the legacy GraphNode[] is unused.
              graph: [],
              paths: pinnedGraph.paths,
              links: pinnedGraph.links,
              dots: pinnedGraph.dots,
              commitLeftMargin: pinnedGraph.commitLeftMargin,
              pinnedHash: found.hash,
            },
          });
          break;
        }
        case 'getBranches': {
          const [head, branches, tags, remotes, stashes, worktrees] = await Promise.all([
            this.gitService.head(),
            this.gitService.branches(),
            this.gitService.tags(),
            this.gitService.remotes(),
            this.gitService.stashList(),
            this.gitService.worktreeList(),
          ]);
          this.post({
            type: 'branchData',
            payload: { head, branches, tags, remotes, stashes, worktrees },
          });
          // Follow the repository's own bisect state so a bisect started or
          // reset in a terminal shows/clears the banner like a UI-driven one.
          this.post({ type: 'bisectState', payload: { message: await this.gitService.bisectStatus().catch(() => null) } });
          this.processPendingModal();
          this.processPendingReveal();
          break;
        }
        case 'getRepoList': {
          await this.sendRepoList(true);
          break;
        }
        case 'getCommitDiff': {
          // Guard against rapid clicks on different commits: only the most
          // recently requested file list is delivered to the webview.
          const ticket = this.commitFilesSequence.issue();
          const commitFiles = await this.gitService.showCommitFiles(message.payload.hash);
          if (!this.commitFilesSequence.isCurrent(ticket)) break;
          this.post({
            type: 'commitDiffData',
            payload: { hash: message.payload.hash, files: commitFiles },
          });
          break;
        }
        case 'getGrammar': {
          await this.postGrammar(message.payload.requestId, message.payload.languageId);
          break;
        }
        case 'getFileDiff': {
          const ticket = this.fileDiffSequence.issue();
          const diffs = await this.gitService.showCommitDiff(message.payload.hash, message.payload.file);
          if (!this.fileDiffSequence.isCurrent(ticket)) break;
          this.post({
            type: 'fileDiffData',
            payload: { hash: message.payload.hash, file: message.payload.file, diff: diffs[0] || null },
          });
          break;
        }
        case 'getMultiCommitSections': {
          const ticket = this.multiCommitSectionsSequence.issue();
          const result = await this.gitService.multiCommitSections(message.payload.hashes);
          if (!this.multiCommitSectionsSequence.isCurrent(ticket)) break;
          this.post({
            type: 'multiCommitSectionsData',
            payload: {
              files: result.files.map(f => ({ path: f.path, status: f.status })),
              sections: result.sections,
            },
          });
          break;
        }
        case 'getResetImpact': {
          // Best effort: on failure the modal simply shows no warning.
          const impact = await this.gitService.resetImpact(message.payload.ref)
            .catch(() => ({ lost: 0, isAncestor: true }));
          this.post({ type: 'resetImpact', payload: { requestId: message.payload.requestId, ...impact } });
          break;
        }
        case 'checkDirty': {
          const dirty = await this.gitService.isDirty();
          this.post({ type: 'dirtyState', payload: { dirty, requestId: message.payload?.requestId } });
          break;
        }
        case 'getUncommittedDiff': {
          const result = await this.gitService.getUncommittedDiff();
          this.post({ type: 'uncommittedDiffData', payload: result });
          break;
        }
        case 'getUncommittedFileDiff': {
          // Same guard as getFileDiff: rapid switching between uncommitted files
          // must not let a slow earlier diff overwrite the current selection.
          const ticket = this.fileDiffSequence.issue();
          const diff = await this.gitService.getUncommittedFileDiff(message.payload.file, message.payload.staged);
          if (!this.fileDiffSequence.isCurrent(ticket)) break;
          const key = (message.payload.staged ? 'staged' : 'unstaged') + ':' + message.payload.file;
          this.post({ type: 'fileDiffData', payload: { hash: 'UNCOMMITTED', file: message.payload.file, key, diff } });
          break;
        }
        case 'predictConflicts': {
          const result = message.payload.mode === 'rebase'
            ? await this.gitService.predictRebaseConflicts(message.payload.ours, message.payload.theirs)
            : await this.gitService.predictConflicts(message.payload.ours, message.payload.theirs, message.payload.mergeBase);
          this.post({
            type: 'conflictPrediction',
            payload: { ...result, requestId: message.payload.requestId },
          });
          break;
        }
        case 'predictCherryPickConflicts': {
          const result = await this.gitService.predictCherryPickConflicts(message.payload.commits);
          this.post({ type: 'conflictPrediction', payload: { ...result, requestId: message.payload.requestId } });
          break;
        }
        case 'checkout': {
          // "Stash and checkout" sets the local changes aside and leaves them
          // in the stash — it must not pop them back, which would carry them
          // onto the target branch (identical to "keep changes and checkout").
          if (message.payload.stash) {
            await this.gitService.stashSave('Auto-stash before checkout', message.payload.stashUntracked);
          }
          if (message.payload.clean) {
            await this.gitService.clean();
          }
          await this.gitService.checkout(message.payload.ref, { force: message.payload.force, merge: message.payload.merge });
          if (message.payload.pullAfter) {
            await this.gitService.pull();
          }
          this.post({
            type: 'operationComplete',
            payload: { operation: 'checkout', success: true },
          });
          const checkedOutRef = await this.abbrev(message.payload.ref);
          vscode.window.showInformationMessage(t('checkedOut', checkedOutRef));
          if (message.payload.stash) {
            vscode.window.showInformationMessage(t('changesStashed'));
          }
          await this.refreshAll();
          break;
        }
        case 'createBranch': {
          if (message.payload.checkout) {
            // Same as checkout: stashing sets changes aside; do not pop them back.
            if (message.payload.stash) {
              await this.gitService.stashSave('Auto-stash before checkout', message.payload.stashUntracked);
            }
            if (message.payload.clean) {
              await this.gitService.clean();
            }
            await this.gitService.createAndCheckoutBranch(message.payload.name, message.payload.startPoint, { merge: message.payload.merge });
          } else {
            await this.gitService.createBranch(message.payload.name, message.payload.startPoint);
          }
          // Optional follow-up: publish the new branch to the default remote
          // with -u. Non-fatal — the branch already exists locally.
          if (message.payload.publish) {
            try {
              await this.gitService.publishBranch(message.payload.name);
            } catch (err) {
              this.post({ type: 'error', payload: { message: t('publishBranchFailed', message.payload.name, err instanceof Error ? err.message : String(err)) } });
            }
          }
          this.post({
            type: 'operationComplete',
            payload: { operation: 'createBranch', success: true },
          });
          vscode.window.showInformationMessage(
            message.payload.checkout
              ? t('branchCreatedAndCheckedOut', message.payload.name)
              : t('branchCreated', message.payload.name)
          );
          if (message.payload.checkout && message.payload.stash) {
            vscode.window.showInformationMessage(t('changesStashed'));
          }
          await this.refreshAll();
          break;
        }
        case 'deleteBranch': {
          // Remove linked worktree first (branch can't be deleted while in use by a worktree)
          if (message.payload.worktreePath) {
            await this.gitService.worktreeRemove(message.payload.worktreePath, true);
          }
          await this.gitService.deleteBranch(message.payload.name, message.payload.force);
          // Delete remote branch if requested
          if (message.payload.deleteRemote) {
            const branches = await this.gitService.branches();
            const localInfo = branches.find(b => !b.remote && b.name === message.payload.name);
            if (localInfo?.upstream) {
              const remoteNames = (await this.gitService.remotes()).map(r => r.name);
              const { remote, branch } = splitUpstreamRef(localInfo.upstream, remoteNames);
              await this.gitService.deleteRemoteBranch(branch, remote);
            } else {
              // Fallback: try origin
              try { await this.gitService.deleteRemoteBranch(message.payload.name); } catch { /* ignore */ }
            }
          }
          this.post({
            type: 'operationComplete',
            payload: { operation: 'deleteBranch', success: true },
          });
          vscode.window.showInformationMessage(t('branchDeleted', message.payload.name));
          await this.refreshAll();
          break;
        }
        case 'deleteRemoteBranch': {
          await this.gitService.deleteRemoteBranch(message.payload.name, message.payload.remote);
          this.post({
            type: 'operationComplete',
            payload: { operation: 'deleteRemoteBranch', success: true },
          });
          vscode.window.showInformationMessage(t('remoteBranchDeleted', message.payload.remote, message.payload.name));
          await this.refreshAll();
          break;
        }
        case 'renameBranch': {
          await this.gitService.renameBranch(message.payload.oldName, message.payload.newName);
          this.post({
            type: 'operationComplete',
            payload: { operation: 'renameBranch', success: true },
          });
          vscode.window.showInformationMessage(t('branchRenamed', message.payload.newName));
          await this.refreshAll();
          break;
        }
        case 'setUpstream': {
          await this.gitService.setUpstream(message.payload.branch, message.payload.remote, message.payload.remoteBranch, { createRemote: message.payload.createRemote });
          this.post({ type: 'operationComplete', payload: { operation: 'setUpstream', success: true } });
          await this.refreshAll();
          break;
        }
        case 'fastForward': {
          if (message.payload.noCheckout) {
            // Update the (non-current) branch in place without switching to it.
            // Pure ref fast-forward — the working tree and current branch are
            // untouched, so no stash/clean dance is needed.
            await this.gitService.fastForwardRef(message.payload.local, message.payload.remote);
          } else {
            // Fast-forward is a sync (like pull, and git's `merge --autostash`):
            // stash so the working tree is clean for the ff-merge, then pop to
            // restore the changes — unlike a plain checkout, which sets them aside.
            if (message.payload.stash) {
              await this.gitService.stashSave('Auto-stash before fast-forward', message.payload.stashUntracked);
            }
            if (message.payload.clean) {
              await this.gitService.clean();
            }
            try {
              await this.gitService.checkout(message.payload.local, {});
              await this.gitService.merge(message.payload.remote, { ffOnly: true });
            } finally {
              if (message.payload.stash) {
                try {
                  await this.gitService.stashPop(0);
                } catch {
                  this.post({ type: 'error', payload: { message: t('stashPopAfterFastForwardFailed') } });
                }
              }
            }
          }
          this.post({
            type: 'operationComplete',
            payload: { operation: 'checkout', success: true },
          });
          vscode.window.showInformationMessage(t('fastForwarded', message.payload.local, message.payload.remote));
          await this.refreshAll();
          break;
        }
        case 'merge': {
          await this.gitService.merge(message.payload.branch, { noFf: message.payload.noFf, ffOnly: message.payload.ffOnly, squash: message.payload.squash });
          // Optional follow-ups. A merge creates a new commit (no history
          // rewrite) so the push needs no force. Both follow-ups are non-fatal:
          // the merge already succeeded, so surface failures separately.
          if (message.payload.deleteSource) {
            try {
              await this.gitService.deleteBranch(message.payload.branch);
            } catch (err) {
              this.post({ type: 'error', payload: { message: t('deleteSourceAfterMergeFailed', message.payload.branch, err instanceof Error ? err.message : String(err)) } });
            }
          }
          let pushFailed = false;
          if (message.payload.pushAfter) {
            try {
              await this.gitService.pushCurrentBranch();
            } catch (err) {
              pushFailed = true;
              this.post({ type: 'error', payload: { message: t('pushAfterMergeFailed', err instanceof Error ? err.message : String(err)) } });
            }
          }
          this.post({
            type: 'operationComplete',
            payload: { operation: 'merge', success: true },
          });
          if (message.payload.pushAfter && !pushFailed) {
            vscode.window.showInformationMessage(t('mergedAndPushed', message.payload.branch));
          } else {
            vscode.window.showInformationMessage(t('merged', message.payload.branch));
          }
          await this.refreshAll();
          break;
        }
        case 'abortMerge': {
          await this.gitService.abortMerge();
          this.post({
            type: 'operationComplete',
            payload: { operation: 'abortMerge', success: true },
          });
          await this.refreshAll();
          break;
        }
        case 'openDiff': {
          if (message.payload.ref1 && message.payload.ref2) {
            await this.openCompareDiffInEditor(message.payload.file, message.payload.ref1, message.payload.ref2);
          } else {
            await this.openDiffInEditor(
              message.payload.file,
              message.payload.staged ?? false,
              message.payload.commitHash,
            );
          }
          break;
        }
        case 'openExternalDiff': {
          // Hand one changed file to git's configured difftool (#83) - binary
          // files in particular can't be shown in VS Code's text diff. The
          // service spawns the GUI detached and returns once it has launched;
          // with no difftool configured it launches nothing and returns false.
          try {
            const file = this.assertSafeArgPath(message.payload.file, 'openExternalDiff');
            this.resolveRepoRelativePath(file, 'openExternalDiff');
            const launched = await this.gitService.openExternalDiff(message.payload.hash, file);
            if (!launched) {
              vscode.window.showWarningMessage(t('externalDiffToolNotConfigured'));
            }
          } catch (err) {
            vscode.window.showErrorMessage(
              t('externalDiffFailed', err instanceof Error ? err.message : String(err)),
            );
          }
          break;
        }
        case 'openFile': {
          await this.openFileInEditor(message.payload.file, message.payload.ref);
          break;
        }
        case 'revealInExplorer': {
          const fullPath = this.resolveRepoRelativePath(message.payload.file, 'revealInExplorer');
          await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(fullPath));
          break;
        }
        case 'copyFilePath': {
          const fullPath = this.resolveRepoRelativePath(message.payload.file, 'copyFilePath');
          await vscode.env.clipboard.writeText(fullPath);
          this.post({ type: 'operationComplete', payload: { operation: 'copied', success: true } });
          break;
        }
        case 'openScmView': {
          await vscode.commands.executeCommand('workbench.view.scm');
          // When opened alongside the amend modal, return focus to the webview
          // so the modal stays keyboard-interactive (Escape to close, typing in
          // the message). Without this, focus stays in the SCM view.
          if (message.payload?.returnFocus) {
            this.panel.reveal(this.panel.viewColumn, false);
          }
          break;
        }
        case 'openExternalUrl': {
          const url = message.payload?.url;
          if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
            await vscode.env.openExternal(vscode.Uri.parse(url));
          }
          break;
        }
        case 'toggleReflogCommits': {
          // Search-bar toggle (#64). Persist it as a setting, in the most
          // specific scope that already defines it (otherwise a workspace value
          // would silently override a global write); the configuration
          // listener then re-posts the state and refreshes the graph.
          const reflogCfg = vscode.workspace.getConfiguration('gitGraphPlus');
          const scope = reflogCfg.inspect<boolean>('showReflogCommits');
          const target = scope?.workspaceFolderValue !== undefined
            ? vscode.ConfigurationTarget.WorkspaceFolder
            : scope?.workspaceValue !== undefined
              ? vscode.ConfigurationTarget.Workspace
              : vscode.ConfigurationTarget.Global;
          await reflogCfg.update('showReflogCommits', message.payload.enabled === true, target);
          break;
        }
        case 'openRemoteInBrowser': {
          await openRemoteInBrowser(this.gitService, message.payload.remote);
          break;
        }
        case 'openExtensionSettings': {
          // Opens VS Code Settings pre-filtered to this extension's settings.
          await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:the0807.git-graph-plus');
          break;
        }
        case 'getUserDetails': {
          this.post({ type: 'userDetailsData', payload: await this.gitService.getUserDetails() });
          break;
        }
        case 'setUserDetails': {
          const { scope, name, email } = message.payload;
          await this.gitService.setUserIdentity(scope, name, email);
          this.post({ type: 'operationComplete', payload: { operation: 'setUserDetails', success: true } });
          vscode.window.showInformationMessage(t(scope === 'global' ? 'userDetailsSavedGlobal' : 'userDetailsSavedLocal'));
          break;
        }
        case 'removeUserDetails': {
          const { scope } = message.payload;
          await this.gitService.unsetUserIdentity(scope);
          this.post({ type: 'operationComplete', payload: { operation: 'removeUserDetails', success: true } });
          vscode.window.showInformationMessage(t(scope === 'global' ? 'userDetailsRemovedGlobal' : 'userDetailsRemovedLocal'));
          break;
        }
        case 'amendCommit': {
          await this.gitService.amendCommit(message.payload);
          // Optional follow-up: amend rewrites HEAD, so the push force-pushes
          // with --force-with-lease. Non-fatal — the amend already succeeded.
          let amendPushFailed = false;
          if (message.payload.pushAfter) {
            try {
              await this.gitService.pushCurrentBranch({ force: 'with-lease' });
            } catch (err) {
              amendPushFailed = true;
              this.post({ type: 'error', payload: { message: t('pushAfterAmendFailed', err instanceof Error ? err.message : String(err)) } });
            }
          }
          this.post({
            type: 'operationComplete',
            payload: { operation: 'amendCommit', success: true },
          });
          if (message.payload.pushAfter && !amendPushFailed) {
            vscode.window.showInformationMessage(t('commitAmendedAndPushed'));
          } else {
            vscode.window.showInformationMessage(t('commitAmended'));
          }
          await this.refreshAll();
          break;
        }
        case 'fetch': {
          await this.gitService.fetch(message.payload.remote, { prune: message.payload.prune });
          this.post({
            type: 'operationComplete',
            payload: { operation: 'fetch', success: true },
          });
          vscode.window.showInformationMessage(t('fetched'));
          this.maybeWriteCommitGraph();
          await this.refreshAll();
          break;
        }
        case 'pull': {
          if (message.payload.stash) {
            await this.gitService.stashSave('Auto-stash before pull');
          }
          try {
            await this.gitService.pull(message.payload.remote, message.payload.branch, { rebase: message.payload.rebase });
          } finally {
            if (message.payload.stash) {
              try {
                await this.gitService.stashPop(0);
              } catch {
                this.post({ type: 'error', payload: { message: t('stashPopAfterPullFailed') } });
              }
            }
          }
          this.post({
            type: 'operationComplete',
            payload: { operation: 'pull', success: true },
          });
          vscode.window.showInformationMessage(t('pulled'));
          this.maybeWriteCommitGraph();
          await this.refreshAll();
          break;
        }
        case 'push': {
          if (message.payload.commit) {
            // "Push up to here": only the commits up to this one leave.
            await this.gitService.pushCommit(message.payload.commit, message.payload.remote, { force: message.payload.force });
          } else if (!message.payload.remote && !message.payload.branch) {
            // The webview omits remote/branch when it detects an upstream.
            // Route through the branch-aware helper so a branch renamed since
            // the upstream was configured is published under its real name
            // (a bare `git push` is rejected by git in that case, #97).
            await this.gitService.pushCurrentBranch({ force: message.payload.force });
          } else {
            await this.gitService.push(message.payload.remote, message.payload.branch, { force: message.payload.force, setUpstream: message.payload.setUpstream });
          }
          this.post({
            type: 'operationComplete',
            payload: { operation: 'push', success: true },
          });
          vscode.window.showInformationMessage(t('pushed'));
          await this.refreshAll();
          break;
        }
        case 'addRemote': {
          await this.gitService.addRemote(message.payload.name, message.payload.url);
          this.post({
            type: 'operationComplete',
            payload: { operation: 'addRemote', success: true },
          });
          vscode.window.showInformationMessage(t('remoteAdded', message.payload.name));
          await this.refreshAll();
          break;
        }
        case 'removeRemote': {
          await this.gitService.removeRemote(message.payload.name);
          this.post({
            type: 'operationComplete',
            payload: { operation: 'removeRemote', success: true },
          });
          vscode.window.showInformationMessage(t('remoteRemoved', message.payload.name));
          await this.refreshAll();
          break;
        }
        case 'setRemoteUrl': {
          await this.gitService.setRemoteUrl(message.payload.name, message.payload.url);
          this.post({
            type: 'operationComplete',
            payload: { operation: 'setRemoteUrl', success: true },
          });
          vscode.window.showInformationMessage(t('remoteUrlChanged', message.payload.name));
          await this.refreshAll();
          break;
        }
        case 'rebase': {
          await this.gitService.rebase(message.payload.onto, { autostash: message.payload.autostash });
          // Optional follow-up: push the rebased branch. Rebase rewrites history,
          // so this force-pushes with --force-with-lease. A push failure here is
          // non-fatal — the rebase already succeeded — so surface it separately.
          let pushOutcome: 'pushed' | 'no-remote' | 'failed' | null = null;
          if (message.payload.pushAfter) {
            try {
              const result = await this.gitService.pushCurrentBranch({ force: 'with-lease' });
              pushOutcome = result.pushed ? 'pushed' : 'no-remote';
            } catch (err) {
              pushOutcome = 'failed';
              this.post({ type: 'error', payload: { message: t('pushAfterRebaseFailed', err instanceof Error ? err.message : String(err)) } });
            }
          }
          this.post({
            type: 'operationComplete',
            payload: { operation: 'rebase', success: true },
          });
          const onto = await this.abbrev(message.payload.onto);
          if (pushOutcome === 'pushed') {
            vscode.window.showInformationMessage(t('rebasedAndPushed', onto));
          } else if (pushOutcome === 'no-remote') {
            vscode.window.showInformationMessage(t('pushAfterRebaseNoRemote', onto));
          } else {
            vscode.window.showInformationMessage(t('rebased', onto));
          }
          await this.refreshAll();
          break;
        }
        case 'dragRebase': {
          // Drag A onto B = rebase A onto B, leaving A current. Check out the
          // source directly (not via the checkout message) so no "Checked out"
          // notification fires — only the rebase result is announced.
          if (message.payload.stash) {
            await this.gitService.stashSave('Auto-stash before checkout', message.payload.stashUntracked);
          }
          if (message.payload.clean) {
            await this.gitService.clean();
          }
          const dragCurrent = (await this.gitService.branches()).find(b => b.current)?.name;
          if (dragCurrent !== message.payload.source) {
            await this.gitService.checkout(message.payload.source, { force: message.payload.force, merge: message.payload.merge });
          }
          await this.gitService.rebase(message.payload.target);
          this.post({ type: 'operationComplete', payload: { operation: 'rebase', success: true } });
          vscode.window.showInformationMessage(
            t('rebasedBranchOnto', message.payload.source, message.payload.target),
          );
          await this.refreshAll();
          break;
        }
        case 'dragMerge': {
          // Drag A onto B = merge A into B (always --no-ff), leaving B current.
          // Check out the target directly so no "Checked out" notification fires.
          if (message.payload.stash) {
            await this.gitService.stashSave('Auto-stash before checkout', message.payload.stashUntracked);
          }
          if (message.payload.clean) {
            await this.gitService.clean();
          }
          const mergeCurrent = (await this.gitService.branches()).find(b => b.current)?.name;
          if (mergeCurrent !== message.payload.target) {
            await this.gitService.checkout(message.payload.target, { force: message.payload.force, merge: message.payload.merge });
          }
          await this.gitService.merge(message.payload.source, { noFf: true });
          this.post({ type: 'operationComplete', payload: { operation: 'merge', success: true } });
          vscode.window.showInformationMessage(
            t('mergedBranchInto', message.payload.source, message.payload.target),
          );
          await this.refreshAll();
          break;
        }
        case 'abortRebase': {
          await this.gitService.abortRebase();
          this.post({
            type: 'operationComplete',
            payload: { operation: 'abortRebase', success: true },
          });
          await this.refreshAll();
          break;
        }
        case 'continueRebase': {
          await this.gitService.continueRebase();
          this.post({
            type: 'operationComplete',
            payload: { operation: 'continueRebase', success: true },
          });
          await this.refreshAll();
          break;
        }
        case 'skipRebase': {
          await this.gitService.skipRebase();
          this.post({ type: 'operationComplete', payload: { operation: 'skipRebase', success: true } });
          await this.refreshAll();
          break;
        }
        case 'interactiveRebase': {
          await this.gitService.interactiveRebase(message.payload.base, message.payload.todos, { autostash: message.payload.autostash });
          this.post({ type: 'operationComplete', payload: { operation: 'interactiveRebase', success: true } });
          // A squash routes through this same backend; surface a dedicated
          // confirmation, otherwise a generic one so the rebase never completes
          // silently.
          if (message.payload.squashCount) {
            vscode.window.showInformationMessage(t('squashed', String(message.payload.squashCount)));
          } else {
            vscode.window.showInformationMessage(t('interactiveRebaseComplete'));
          }
          await this.refreshAll();
          break;
        }
        case 'runClassicRebase': {
          const command = buildClassicRebaseCommand(message.payload.base);
          if (!command) { break; }
          const name = 'Git Graph+ Rebase';
          const terminal =
            vscode.window.terminals.find(t => t.name === name && t.exitStatus === undefined)
            ?? vscode.window.createTerminal({ name, cwd: this.repoPath });
          terminal.show();
          terminal.sendText(command, true);
          break;
        }
        case 'getRebaseCommits': {
          const rebaseCommits = await this.gitService.getRebaseCommits(message.payload.base);
          this.post({ type: 'rebaseCommitsData', payload: { base: message.payload.base, commits: rebaseCommits } });
          break;
        }
        case 'reset': {
          await this.gitService.reset(message.payload.ref, message.payload.mode);
          this.post({ type: 'operationComplete', payload: { operation: 'reset', success: true } });
          vscode.window.showInformationMessage(t('resetComplete', await this.abbrev(message.payload.ref)));
          await this.refreshAll();
          break;
        }
        case 'stashSave': {
          const beforeCount = (await this.gitService.stashList()).length;
          await this.gitService.stashSave(message.payload.message, message.payload.includeUntracked, message.payload.keepIndex);
          const afterCount = (await this.gitService.stashList()).length;
          if (afterCount > beforeCount) {
            this.post({ type: 'operationComplete', payload: { operation: 'stashSave', success: true } });
            vscode.window.showInformationMessage(t('changesStashed'));
          } else {
            this.post({ type: 'error', payload: { message: t('noChangesToStash') } });
          }
          await this.refreshAll();
          break;
        }
        case 'stashApply': {
          if (message.payload.drop) {
            await this.gitService.stashPop(message.payload.index);
          } else {
            await this.gitService.stashApply(message.payload.index);
          }
          this.post({ type: 'operationComplete', payload: { operation: 'stashApply', success: true } });
          vscode.window.showInformationMessage(t(message.payload.drop ? 'stashPopped' : 'stashApplied'));
          await this.refreshAll();
          break;
        }
        case 'stashDrop': {
          await this.gitService.stashDrop(message.payload.index);
          this.post({ type: 'operationComplete', payload: { operation: 'stashDrop', success: true } });
          vscode.window.showInformationMessage(t('stashDropped'));
          await this.refreshAll();
          break;
        }
        case 'stashRename': {
          await this.gitService.stashRename(message.payload.index, message.payload.message);
          await this.refreshAll();
          break;
        }
        case 'openStashInMultiDiff': {
          await openStashInMultiDiff(this.gitService, message.payload);
          break;
        }
        case 'worktreeAddModalRequest': {
          const defaultPath = await resolveDefaultWorktreePath(this.gitService, this.gitService.rootPath);
          this.postShowModal({ modal: 'addWorktree', defaultPath, startPoint: message.payload.startPoint });
          break;
        }
        case 'worktreeAdd': {
          const homeDir = process.env.HOME || process.env.USERPROFILE || '';
          const wtPath = this.assertSafeArgPath(
            message.payload.path.replace(/^~/, homeDir),
            'worktreeAdd',
          );
          await this.gitService.worktreeAdd(wtPath, message.payload.branch, message.payload.newBranch);
          this.post({ type: 'operationComplete', payload: { operation: 'worktreeAdd', success: true } });
          vscode.window.showInformationMessage(t('worktreeAdded', message.payload.path));
          await this.refreshAll();
          break;
        }
        case 'worktreeRemove': {
          await this.gitService.worktreeRemove(message.payload.path);
          // Delete linked branch after worktree is removed
          if (message.payload.deleteBranch) {
            await this.gitService.deleteBranch(message.payload.deleteBranch, true);
          }
          this.post({ type: 'operationComplete', payload: { operation: 'worktreeRemove', success: true } });
          vscode.window.showInformationMessage(t('worktreeRemoved'));
          await this.refreshAll();
          break;
        }
        case 'openWorktreeInNewWindow': {
          const resolved = this.assertSafeArgPath(
            message.payload.path.replace(/^~/, process.env.HOME || process.env.USERPROFILE || ''),
            'openWorktreeInNewWindow',
          );
          const wtUri = vscode.Uri.file(resolved);
          await vscode.commands.executeCommand('vscode.openFolder', wtUri, true);
          break;
        }
        case 'cherryPick': {
          // `commits` (oldest→newest) carries a multi-commit selection; fall back
          // to the single `commit` for the original single-commit flow.
          const picks = message.payload.commits ?? [message.payload.commit];
          await this.gitService.cherryPick(picks, { noCommit: message.payload.noCommit });
          // Optional follow-up push (only meaningful when a commit was created).
          // A cherry-pick adds a new commit, so the push needs no force.
          let cherryPushFailed = false;
          if (message.payload.pushAfter && !message.payload.noCommit) {
            try {
              await this.gitService.pushCurrentBranch();
            } catch (err) {
              cherryPushFailed = true;
              this.post({ type: 'error', payload: { message: t('pushAfterCherryPickFailed', err instanceof Error ? err.message : String(err)) } });
            }
          }
          this.post({ type: 'operationComplete', payload: { operation: 'cherryPick', success: true } });
          const cherryLabel = picks.length > 1
            ? t('nCommits', String(picks.length))
            : await this.abbrev(picks[0]);
          if (message.payload.pushAfter && !message.payload.noCommit && !cherryPushFailed) {
            vscode.window.showInformationMessage(t('cherryPickedAndPushed', cherryLabel));
          } else {
            vscode.window.showInformationMessage(t('cherryPicked', cherryLabel));
          }
          await this.refreshAll();
          break;
        }
        case 'revert': {
          await this.gitService.revert(message.payload.commit, { noCommit: message.payload.noCommit });
          // Optional follow-up push (only meaningful when a commit was created).
          // A revert adds a new commit, so the push needs no force.
          let revertPushFailed = false;
          if (message.payload.pushAfter && !message.payload.noCommit) {
            try {
              await this.gitService.pushCurrentBranch();
            } catch (err) {
              revertPushFailed = true;
              this.post({ type: 'error', payload: { message: t('pushAfterRevertFailed', err instanceof Error ? err.message : String(err)) } });
            }
          }
          this.post({ type: 'operationComplete', payload: { operation: 'revert', success: true } });
          if (message.payload.pushAfter && !message.payload.noCommit && !revertPushFailed) {
            vscode.window.showInformationMessage(t('revertedAndPushed', await this.abbrev(message.payload.commit)));
          } else {
            vscode.window.showInformationMessage(t('reverted', await this.abbrev(message.payload.commit)));
          }
          await this.refreshAll();
          break;
        }
        case 'commitFixup': {
          await this.gitService.commitFixup(message.payload.commit);
          this.post({ type: 'operationComplete', payload: { operation: 'commitFixup', success: true } });
          vscode.window.showInformationMessage(t('committedFixup', await this.abbrev(message.payload.commit)));
          await this.refreshAll();
          break;
        }
        case 'commitSquash': {
          await this.gitService.commitSquash(message.payload.commit);
          this.post({ type: 'operationComplete', payload: { operation: 'commitSquash', success: true } });
          vscode.window.showInformationMessage(t('committedSquash', await this.abbrev(message.payload.commit)));
          await this.refreshAll();
          break;
        }
        case 'commitAmendFixup': {
          await this.gitService.commitAmendFixup(message.payload.commit, message.payload.message);
          this.post({ type: 'operationComplete', payload: { operation: 'commitAmendFixup', success: true } });
          vscode.window.showInformationMessage(t('committedAmendFixup', await this.abbrev(message.payload.commit)));
          await this.refreshAll();
          break;
        }
        case 'createTag': {
          await this.gitService.createTag(message.payload.name, message.payload.ref, message.payload.message);
          this.post({ type: 'operationComplete', payload: { operation: 'createTag', success: true } });
          vscode.window.showInformationMessage(t('tagCreated', message.payload.name));
          await this.refreshAll();
          break;
        }
        case 'deleteTag': {
          await this.gitService.deleteTag(message.payload.name);
          this.post({ type: 'operationComplete', payload: { operation: 'deleteTag', success: true } });
          vscode.window.showInformationMessage(t('tagDeleted', message.payload.name));
          await this.refreshAll();
          break;
        }
        case 'showTagDetails': {
          const tags = await this.gitService.tags();
          const tag = tags.find(t => t.name === message.payload.name);
          if (tag) {
            this.post({ type: 'tagDetailsData', payload: tag });
          }
          break;
        }
        case 'getCommitData': {
          const commit = await this.gitService.searchByHash(message.payload.hash);
          if (commit) {
            this.post({ type: 'commitData', payload: { commit } });
          }
          break;
        }
        case 'getSignatureStatuses': {
          // Visible graph rows, batched by the webview (issue #73).
          const statuses = await this.gitService.getSignatureStatuses(message.payload.hashes);
          this.post({ type: 'signatureStatuses', payload: { statuses } });
          break;
        }
        case 'getCommitSignature': {
          const signature = await this.gitService.getCommitSignature(message.payload.hash);
          this.post({ type: 'commitSignatureData', payload: { hash: message.payload.hash, signature } });
          break;
        }
        case 'searchCommits': {
          // searchSequence guards against a stale response overwriting a
          // newer one when the user types fast. Same pattern as getLog.
          const seq = this.searchSequence.issue();
          const results = await this.gitService.searchCommits(message.payload.query, {
            author: message.payload.author,
            after: message.payload.after,
            before: message.payload.before,
          });
          if (!this.searchSequence.isCurrent(seq)) break;
          this.post({ type: 'searchResults', payload: { commits: results, graph: [] } });
          break;
        }
        case 'searchByHash': {
          const seq = this.searchSequence.issue();
          const found = await this.gitService.searchByHash(message.payload.hash);
          if (!this.searchSequence.isCurrent(seq)) break;
          this.post({ type: 'searchResults', payload: { commits: found ? [found] : [], graph: [] } });
          break;
        }
        case 'searchByFile': {
          const seq = this.searchSequence.issue();
          const results = await this.gitService.searchByFile(message.payload.file);
          if (!this.searchSequence.isCurrent(seq)) break;
          this.post({ type: 'searchResults', payload: { commits: results, graph: [] } });
          break;
        }
        case 'getActivityLog': {
          this.post({ type: 'activityLogData', payload: this.gitService.getActivityLog() });
          break;
        }
        case 'getReflog': {
          const seq = this.reflogSequence.issue();
          const result = await this.gitService.getReflog(message.payload?.limit ?? 200, message.payload?.ref ?? 'HEAD');
          if (!this.reflogSequence.isCurrent(seq)) break;
          this.post({ type: 'reflogData', payload: result });
          break;
        }
        // --- Bisect ---
        case 'bisectStart': {
          const result = await this.gitService.bisectStart(message.payload.bad, message.payload.good);
          this.post({ type: 'operationComplete', payload: { operation: 'bisectStart', success: true } });
          this.post({ type: 'bisectResult', payload: { message: result } });
          await this.refreshAll();
          break;
        }
        case 'bisectGood': {
          const result = await this.gitService.bisectGood(message.payload.ref);
          this.post({ type: 'bisectResult', payload: { message: result } });
          await this.refreshAll();
          break;
        }
        case 'bisectBad': {
          const result = await this.gitService.bisectBad(message.payload.ref);
          this.post({ type: 'bisectResult', payload: { message: result } });
          await this.refreshAll();
          break;
        }
        case 'bisectSkip': {
          const result = await this.gitService.bisectSkip();
          this.post({ type: 'bisectResult', payload: { message: result } });
          await this.refreshAll();
          break;
        }
        case 'bisectReset': {
          await this.gitService.bisectReset();
          this.post({ type: 'operationComplete', payload: { operation: 'bisectReset', success: true } });
          await this.refreshAll();
          break;
        }
        // --- Statistics ---
        case 'getStats': {
          const seq = this.statsSequence.issue();
          const [byAuthor, byWeekdayHour] = await Promise.all([
            this.gitService.statsCommitsByAuthor(),
            this.gitService.statsCommitsByWeekdayHour(),
          ]);
          if (!this.statsSequence.isCurrent(seq)) break;
          this.post({
            type: 'statsData',
            payload: { byAuthor, byWeekdayHour },
          });
          break;
        }
        case 'copyToClipboard': {
          await vscode.env.clipboard.writeText(message.payload.text);
          this.post({ type: 'operationComplete', payload: { operation: 'copied', success: true } });
          break;
        }
        case 'showNotification': {
          vscode.window.showInformationMessage(message.payload.message);
          break;
        }
        case 'saveCommitPatch': {
          const { hash, paths } = message.payload;
          const patch = await this.gitService.formatPatch(hash, paths);
          const isSubset = Array.isArray(paths) && paths.length > 0;
          const fileName = `${await this.abbrev(hash)}${isSubset ? '-partial' : ''}.patch`;
          const uri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(path.join(this.repoPath, fileName)),
            filters: { 'Patch files': ['patch'] },
          });
          if (uri) {
            await vscode.workspace.fs.writeFile(uri, Buffer.from(patch, 'latin1'));
          }
          break;
        }
        case 'restoreStashFiles': {
          const { index, paths: stashPaths } = message.payload;
          await this.gitService.stashRestoreFiles(index, stashPaths);
          this.post({ type: 'operationComplete', payload: { operation: 'restoreStashFiles', success: true } });
          // List up to 3 file names; collapse the rest into a "+N more" suffix
          // so the toast stays a single readable line.
          const MAX_LISTED = 3;
          const names = stashPaths.map(p => path.basename(p));
          let fileList = names.slice(0, MAX_LISTED).join(', ');
          if (names.length > MAX_LISTED) {
            fileList += t('stashFilesRestoredMore', String(names.length - MAX_LISTED));
          }
          vscode.window.showInformationMessage(
            t('stashFilesRestored', String(stashPaths.length), `stash@{${index}}`, fileList),
          );
          await this.refreshAll();
          break;
        }
        case 'reverseCommitChanges': {
          const { commit, file, hunkIndex, lineIndices } = message.payload;
          await this.gitService.reverseCommitChanges(commit, file, { hunkIndex, lineIndices });
          this.post({ type: 'operationComplete', payload: { operation: 'reverseCommitChanges', success: true } });
          vscode.window.showInformationMessage(t('reversedFileChange', path.basename(file)));
          await this.refreshAll();
          break;
        }
        // Compare mode sends the file list only; each file's diff is fetched
        // when it is opened (getCompareFileDiff). Shipping every diff with both
        // sides' full text up front spawned two `git show` per changed file and
        // could push hundreds of MB over IPC for distant commits.
        case 'compareToWorking': {
          const workingFiles = await this.gitService.diffFiles(message.payload.hash);
          this.post({ type: 'commitDiffData', payload: { hash: '', files: workingFiles } });
          break;
        }
        case 'compareCommits': {
          const compareFiles = await this.gitService.diffFiles(message.payload.ref1, message.payload.ref2);
          this.post({ type: 'commitDiffData', payload: { hash: '', files: compareFiles } });
          break;
        }
        case 'getCompareFileDiff': {
          const { ref1, ref2, file, oldPath } = message.payload;
          const paths = oldPath && oldPath !== file ? [oldPath, file] : [file];
          const ticket = this.fileDiffSequence.issue();
          const diffs = ref2
            ? await this.gitService.diffCommits(ref1, ref2, paths)
            : await this.gitService.diffCommitToWorking(ref1, paths);
          if (!this.fileDiffSequence.isCurrent(ticket)) break;
          const found = diffs.find(d => d.file === file || d.newFile === file) ?? diffs[0];
          // Keyed by the requested path: the webview caches diffs by `file`, and a
          // mismatch would make it ask for the same file again.
          const diff = found ? { ...found, file } : null;
          this.post({ type: 'fileDiffData', payload: { hash: '', file, diff, compare: { ref1, ref2 } } });
          break;
        }
        // --- File tree at commit ---
        case 'lsTree': {
          const entries = await this.gitService.lsTree(message.payload.ref, message.payload.path);
          this.post({ type: 'lsTreeData', payload: { ref: message.payload.ref, path: message.payload.path, entries } });
          break;
        }
        // --- Git Flow ---
        case 'checkFlowStatus': {
          const installed = await this.gitService.isFlowInstalled();
          let initialized = false;
          let config = null;
          if (installed) {
            initialized = await this.gitService.isFlowInitialized();
            if (initialized) {
              config = await this.gitService.getFlowConfig();
            }
          }
          this.post({ type: 'flowStatus', payload: { installed, initialized, config } });
          break;
        }
        case 'flowInit': {
          await this.gitService.flowInit(message.payload);
          this.post({ type: 'operationComplete', payload: { operation: 'flowInit', success: true } });
          await this.refreshAll();
          break;
        }
        case 'flowAction': {
          const { flowType, action, name } = message.payload;
          if (action === 'start') {
            if (flowType === 'feature') await this.gitService.flowFeatureStart(name);
            else if (flowType === 'release') await this.gitService.flowReleaseStart(name);
            else if (flowType === 'hotfix') await this.gitService.flowHotfixStart(name);
            else throw new Error(`Unknown flow type: ${flowType}`);
          } else if (action === 'finish') {
            if (flowType === 'feature') await this.gitService.flowFeatureFinish(name);
            else if (flowType === 'release') await this.gitService.flowReleaseFinish(name);
            else if (flowType === 'hotfix') await this.gitService.flowHotfixFinish(name);
            else throw new Error(`Unknown flow type: ${flowType}`);
          } else {
            throw new Error(`Unknown flow action: ${action}`);
          }
          this.post({ type: 'operationComplete', payload: { operation: `flow-${action}`, success: true } });
          await this.refreshAll();
          break;
        }
        case 'getFlowBranches': {
          const branches = await this.gitService.getFlowBranches();
          this.post({ type: 'flowBranches', payload: branches });
          break;
        }
        case 'getDefaultBranch': {
          const name = await this.gitService.defaultBranch();
          this.post({ type: 'defaultBranch', payload: { name } });
          break;
        }
        // --- Submodule ---
        case 'getSubmodules': {
          const submodules = await this.gitService.submoduleStatus();
          this.post({ type: 'submoduleData', payload: submodules });
          break;
        }
        case 'submoduleUpdate': {
          await this.gitService.submoduleUpdate(true);
          this.post({ type: 'operationComplete', payload: { operation: 'submoduleUpdate', success: true } });
          break;
        }
        // --- LFS ---
        case 'getLfsFiles': {
          if (message.payload?.recheckLocks) { this.gitService.resetLfsLocksBackoff(); }
          await this.postLfsData();
          break;
        }
        case 'lfsLock': {
          await this.gitService.lfsLock(message.payload.file);
          this.post({ type: 'operationComplete', payload: { operation: 'lfsLock', success: true } });
          // Refresh LFS data
          await this.postLfsData();
          break;
        }
        case 'lfsUnlock': {
          await this.gitService.lfsUnlock(message.payload.file, message.payload.force);
          this.post({ type: 'operationComplete', payload: { operation: 'lfsUnlock', success: true } });
          // Refresh LFS data
          await this.postLfsData();
          break;
        }
        // --- Worktree ---
        case 'getWorktrees': {
          const worktrees = await this.gitService.worktreeList();
          this.post({ type: 'worktreeData', payload: worktrees });
          break;
        }
        case 'pruneWorktrees': {
          await this.gitService.worktreePrune();
          this.post({ type: 'operationComplete', payload: { operation: 'pruneWorktrees', success: true } });
          await this.refreshAll();
          break;
        }
        // --- Tag Push ---
        case 'pushTag': {
          if (message.payload.remote) {
            await this.gitService.pushTag(message.payload.name, message.payload.remote);
          } else {
            await this.gitService.pushTagToAllRemotes(message.payload.name);
          }
          this.post({ type: 'operationComplete', payload: { operation: 'pushTag', success: true } });
          break;
        }
        case 'pushAllTags': {
          await this.gitService.pushAllTags(message.payload.remote);
          this.post({ type: 'operationComplete', payload: { operation: 'pushAllTags', success: true } });
          break;
        }
        case 'deleteRemoteTag': {
          if (message.payload.remote) {
            await this.gitService.deleteRemoteTag(message.payload.name, message.payload.remote);
          } else {
            await this.gitService.deleteTagFromAllRemotes(message.payload.name);
          }
          this.post({ type: 'operationComplete', payload: { operation: 'deleteRemoteTag', success: true } });
          await this.refreshAll();
          break;
        }
        // --- Avatar (cached in the extension host; see AvatarCache) ---
        case 'getAvatar': {
          // The reply names the mode it was resolved in, so the webview can
          // drop a slow Gravatar fetch that lands after a switch to local/off.
          const { email } = message.payload;
          const mode = readAvatarMode();
          const dataUri = mode === 'online'
            ? await MainPanel.getAvatarCache().get(email)
            : mode === 'local' ? localAvatar(email, AVATAR_SIZE) : null;
          this.post({ type: 'avatarData', payload: { email, mode, dataUri } });
          break;
        }
        // --- Image Diff ---
        case 'getImageAtRef': {
          const { ref, path: filePath } = message.payload;
          const mimeMap: Record<string, string> = {
            '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
            '.gif': 'image/gif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml',
            '.webp': 'image/webp', '.ico': 'image/x-icon',
          };
          const ext = '.' + filePath.split('.').pop()?.toLowerCase();
          const mimeType = mimeMap[ext] || 'image/png';

          try {
            let base64: string;
            if (ref === 'working') {
              // Read from working tree
              const fullPath = path.join(this.repoPath, filePath);
              const relative = path.relative(this.repoPath, fullPath);
              if (relative.startsWith('..') || path.isAbsolute(relative)) {
                throw new Error('Invalid file path');
              }
              const buffer = await readFile(fullPath);
              base64 = buffer.toString('base64');
            } else {
              base64 = await this.gitService.getImageBase64(ref, filePath);
            }
            this.post({
              type: 'imageData',
              payload: { ref, path: filePath, base64, mimeType },
            });
          } catch {
            this.post({
              type: 'imageData',
              payload: { ref, path: filePath, base64: '', mimeType },
            });
          }
          break;
        }
        // --- Repo Switch ---
        case 'switchRepo': {
          const newPath = message.payload.path;
          // Constrain to repos we discovered for the workspace. Without this
          // guard the webview could point the extension at any directory on
          // disk and every subsequent git command would run there.
          if (typeof newPath !== 'string' || newPath.length === 0) {
            throw new Error('Invalid path for switchRepo');
          }
          const allowed = this.cachedRepos.some(r => r.path === newPath);
          if (!allowed) {
            throw new Error(`Repo not in discovered list: ${newPath}`);
          }
          this.swapRepo(newPath);

          // Update repo list in webview with cached repos but new active path.
          // Send this BEFORE refreshAll so the dropdown updates instantly.
          this.post({
            type: 'repoList',
            payload: { repos: this.cachedRepos, active: this.repoPath },
          });

          await this.refreshAll();
          break;
        }
        case 'stageFile': {
          await this.gitService.stageFile(message.payload.file);
          // Refresh conflict status after staging
          if (this.allConflictFiles.length > 0) {
            const [stillConflicting, opState] = await Promise.all([
              this.gitService.getConflictFiles(),
              this.gitService.getOperationState(),
            ]);
            const conflictSet = new Set(stillConflicting);
            if (opState.type) {
              this.post({
                type: 'conflictData',
                payload: {
                  operation: opState.type,
                  files: this.allConflictFiles.map(f => ({ path: f, resolved: !conflictSet.has(f) })),
                },
              });
            }
          }
          break;
        }
        case 'refreshConflicts': {
          if (this.allConflictFiles.length > 0) {
            const [stillConflicting, opState] = await Promise.all([
              this.gitService.getConflictFiles(),
              this.gitService.getOperationState(),
            ]);
            const conflictSet = new Set(stillConflicting);
            if (opState.type) {
              this.post({
                type: 'conflictData',
                payload: {
                  operation: opState.type,
                  files: this.allConflictFiles.map(f => ({ path: f, resolved: !conflictSet.has(f) })),
                },
              });
            }
          }
          break;
        }
        case 'continueOperation': {
          await this.gitService.continueOperation();
          // A step can succeed without finishing the operation: `rebase --continue`
          // stops at the next `edit` commit with exit 0. Report what git actually
          // left behind, not a blanket success. (A new conflict exits non-zero and
          // is reported by the catch below.)
          const opState = await this.gitService.getOperationState();
          this.allConflictFiles = [];
          if (opState.type === 'rebase') {
            this.post({ type: 'operationPaused', payload: { operation: 'rebase' } });
          } else {
            this.post({ type: 'operationComplete', payload: { operation: 'continue', success: true } });
          }
          await this.refreshAll();
          break;
        }
        case 'abortOperation': {
          await this.gitService.abortOperation();
          this.allConflictFiles = [];
          this.post({ type: 'operationComplete', payload: { operation: 'abort', success: true } });
          await this.refreshAll();
          break;
        }
        case 'openConflictFile': {
          const fullPath = this.resolveRepoRelativePath(message.payload.file, 'openConflictFile');
          const fileUri = vscode.Uri.file(fullPath);
          // Follow the native git.mergeEditor preference (#67): only try the
          // 3-way merge editor when it is enabled (the VS Code default).
          const useMergeEditor = vscode.workspace.getConfiguration('git').get<boolean>('mergeEditor', true);
          if (useMergeEditor) {
            // Try to open in VS Code's 3-way merge editor, fallback to normal editor
            try {
              await vscode.commands.executeCommand('git.openMergeEditor', fileUri);
            } catch {
              await vscode.window.showTextDocument(fileUri);
            }
          } else {
            await vscode.window.showTextDocument(fileUri);
          }
          break;
        }
        case 'setUiPref': {
          const current = MainPanel.readUiPrefs();
          void MainPanel.globalState?.update('gitGraphPlus.uiPrefs', { ...current, ...message.payload });
          break;
        }
        default:
          break;
      }
    } catch (err: unknown) {
      // Use stderr directly for GitError (cleaner than the full "git xxx failed (exit N): ..." message)
      const errorMessage = err instanceof GitError ? formatGitError(err.stderr) : err instanceof Error ? err.message : String(err);

      // Detect non-git-repo errors early to avoid unnecessary follow-up git calls
      if (err instanceof GitError && /not a git repository/.test(err.stderr)) {
        this.post({ type: 'notGitRepo' });
        return;
      }

      // Detect authentication errors and show a helpful message
      if (err instanceof GitError && isAuthFailure(err.stderr)) {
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
  private async openFileInEditor(file: string, ref?: string): Promise<void> {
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

  private async openDiffInEditor(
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

  private async openCompareDiffInEditor(file: string, ref1: string, ref2: string): Promise<void> {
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

  private restoreGraphState(): void {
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
  private buildLogPayload(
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
      // The webview renders from paths/links/dots; the legacy GraphNode[] is
      // unused, so we skip building and sending it (saves CPU + IPC payload).
      graph: [],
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
  private postFilteredLog(): void {
    const raw = this.rawLog;
    if (!raw) return;
    this.post({
      type: 'logData',
      payload: this.buildLogPayload(raw.commits, raw.branches, raw.hasMore, raw.remoteFilter, raw.branchFilter, raw.limit, true),
    });
  }

  /** Expand folds (outermost first) and/or turn Simplify off until `hash` shows. */
  private unhide(hash: string): void {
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
  private async refreshAll(scope: 'full' | 'status' = 'full'): Promise<void> {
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
      const refreshCfg = vscode.workspace.getConfiguration('gitGraphPlus');
      const sortOrder = refreshCfg.get<'author-date' | 'date' | 'topological'>('graphSortOrder', 'topological');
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
        const [allFetched, head, branches, tags, remotes, stashes, worktrees, bisect] = await Promise.all([
          this.gitService.log(logArgs),
          this.gitService.head(),
          this.gitService.branches(),
          this.gitService.tags(),
          this.gitService.remotes(),
          this.gitService.stashList(),
          this.gitService.worktreeList(),
          this.gitService.bisectStatus().catch(() => null),
        ]);
        if (repoGeneration !== this.repoGeneration) return;
        // Send as single combined message to ensure atomic update
        this.post({
          type: 'fullRefresh',
          payload: {
            logData: buildLogData(allFetched, branches),
            branchData: { head, branches, tags, remotes, stashes, worktrees },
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
        this.refreshAll(next);
      }
    }
  }

  /**
   * Write or refresh the commit-graph file in the background (see
   * GitService.ensureCommitGraph): on open, on repo switch, and after a fetch
   * or pull brought in new commits. Fire-and-forget; it never surfaces an error.
   */
  private maybeWriteCommitGraph(): void {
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
      this.post({
        type: 'operationComplete',
        payload: { operation: 'merge', success: true },
      });
    }
  }

  /** gitGraphPlus.locale, with 'auto' following VS Code's display language. */
  private static resolveLocale(): string {
    const localeSetting = vscode.workspace.getConfiguration('gitGraphPlus').get<string>('locale', 'auto');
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
