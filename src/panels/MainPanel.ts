import * as vscode from 'vscode';
import * as path from 'path';
import { stat } from 'fs/promises';
import { randomBytes } from 'crypto';
import { GitService, GitError } from '../git/git-service';
import { isAuthFailure, stoppedAtConflict } from '../git/git-error-formatter';
import { configReactions } from './config-reactions';
import { graphLogOptions } from './log-options';
import { RefreshQueue, type RefreshScope } from './refresh-queue';
import { showAuthFailure } from './auth-failure';
import { conflictFileStatuses, readConflictState } from './conflict-state';
import { errorMessageOf } from '../utils/error-message';
import { samePath } from '../utils/path';
import { readTimeoutMs, readInitialCommitCount, readDiffEncoding, readAutoWriteCommitGraph, readAutoRefresh, readBranchColorsSetting, readCommitLinkSettings, readLocaleSetting } from '../utils/config';
import { buildLogPayload, unhideCommit, type GraphView, type LayoutCache, type RawLog } from './log-payload';
import { swapUncommittedRow, windowLog } from '../git/log-window';
import type { BranchData, BranchInfo, Commit, CommitGraphData, BisectState, ConflictPrediction, OperationType, RepoChange, SavedUiPrefs } from '../git/types';
import { compileBranchColorRules, makeBranchColorResolver } from '../git/branch-color-resolver';
import { getBuiltinGitApi } from '../services/vscode-git-bridge';
import { createGitService } from '../services/git-service-factory';
import { FileWatcher } from '../services/file-watcher';
import { AvatarCache } from '../services/avatar-cache';
import { shouldRefreshGraph } from '../services/file-watcher-helpers';
import { resolveGitDirs } from '../git/git-dirs';
import { RepoDiscoveryService, RepoInfo } from '../services/repo-discovery';
import type { WebviewMessage, ExtensionMessage, ShowModalPayload, LfsData, CompletedOperation } from '../utils/message-bus';
import { resolveCommitLinkRules, type LinkRule } from '../git/commit-link-rules';
import {
  resolveRepoRelativePath as resolveRepoRelativePathUtil,
  assertSafeArgPath as assertSafeArgPathUtil,
} from '../utils/path-validation';
import { SequenceGuard } from '../utils/sequence-guard';
import { homeDir } from '../utils/home';
import { MESSAGE_HANDLERS, type PanelContext } from './handlers';
import { PanelAppearance } from './panel-appearance';
import { t } from '../utils/l10n';
import { WEBVIEW_SETTINGS, changedWebviewSettings } from './webview-settings';
import { webviewCsp } from '../utils/webview-csp';
import { runInBackground } from '../utils/background';
import { logWarning } from '../utils/log';
import { isFullHash } from '../git/commit-hash';
import { tagNameOf } from '../git/ref-names';

export class MainPanel {
  public static currentPanel: MainPanel | undefined;
  private static readonly viewType = 'gitGraphPlus';
  private static savedRemoteFilter: string[] | undefined = undefined;
  private static savedBranchFilter: string[] | undefined = undefined;
  // Graph view state (#95 Simplify + collapsed merges), kept for the session
  // like the filters above and restored by the next panel's first getLog.
  private static savedSimplifyGraph = false;
  private static savedCollapsedMerges: string[] = [];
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
  /** The loaded window size; 0 until the first getLog sets it, so an
   *  earlier refresh loads `initialCommitCount` commits. */
  currentLimit = 0;
  currentRemoteFilter: string[] | undefined = undefined;
  currentBranchFilter: string[] | undefined = undefined;
  isFirstGetLog = true;
  private graphStateRestored = false;
  simplifyGraph = false;
  collapsedMerges = new Set<string>();
  /** Last normal (unpinned) log, so view toggles re-render without git log. */
  rawLog: RawLog | null = null;
  /** Layout of the unfiltered rawLog, reused when every view filter is off. */
  private fullGraphCache: LayoutCache | null = null;
  private repoGeneration = 0;
  /** One stale-response guard per kind of request (see SequenceGuard).
   *  Selecting a commit (its file list) and selecting a file (that file's
   *  diff) are separate axes, so a file request must not invalidate a pending
   *  commit-files request and vice versa. `commitFiles` covers
   *  every request that fills the details file list: a commit's files, a
   *  compare and a multi-commit selection. */
  readonly sequences = {
    log: new SequenceGuard(),
    reflog: new SequenceGuard(),
    stats: new SequenceGuard(),
    commitFiles: new SequenceGuard(),
    fileDiff: new SequenceGuard(),
    /** The staged/unstaged lists, asked for again after every repo change. */
    uncommitted: new SequenceGuard(),
  };
  cachedRepos: RepoInfo[] = [];
  private disposed = false;
  /** Running conflict predictions by request id, so the webview can cancel one. */
  private readonly predictionAborts = new Map<string, AbortController>();
  private readonly appearance: PanelAppearance;
  public static onSidebarRefresh: ((data: BranchData, repoPath: string) => void) | null = null;
  public static onRepoChange: ((repoPath: string) => void) | null = null;

  /** Safe postMessage: drops messages after disposal and swallows the throw
   *  that VS Code raises if the underlying webview has gone away. Use this
   *  in every async path that may resolve after the user closes the panel. */
  post(msg: ExtensionMessage): void {
    if (this.disposed) return;
    try {
      void this.panel.webview.postMessage(msg);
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
  async postLfsData(fresh = false): Promise<void> {
    // The answer doesn't depend on the selected commit, and the locks come from
    // the network, so every commit click reuses it until something changes:
    // a watcher event, a repo switch, a lock/unlock or a manual refresh.
    const service = this.gitService;
    const repoGeneration = this.repoGeneration;
    const cached = this.lfsData?.service === service ? this.lfsData : null;
    if (fresh || !cached || cached.filesStale) {
      // A working-tree or index edit can change the LFS file list (ls-files
      // also reads the index) but not the lock server's answer, so a save
      // re-reads the files and keeps the locks instead of asking the server.
      const data = MainPanel.readLfsData(service, !fresh && cached ? cached.data : null);
      this.lfsData = { service, data, filesStale: false };
      // A failure isn't cached; the next click tries again.
      data.catch(() => { if (this.lfsData?.data === data) this.lfsData = null; });
    }
    const data = await this.lfsData!.data;
    // A repo switch during the read: the old repo's answer must not show.
    if (this.repoGeneration !== repoGeneration) return;
    this.post({ type: 'lfsData', payload: data });
  }

  private lfsData: { service: GitService; data: Promise<LfsData>; filesStale: boolean } | null = null;

  /** `previous`: an earlier answer whose locks are still current. */
  private static async readLfsData(service: GitService, previous: Promise<LfsData> | null): Promise<LfsData> {
    const files = await service.lfsLsFiles();
    if (files.length === 0) return { files, locks: [] };
    // Locks were only asked for when there were LFS files.
    const reusable = previous ? await previous.then(p => (p.files.length > 0 ? p : null), () => null) : null;
    return { files, locks: reusable ? reusable.locks : await service.lfsLocks() };
  }

  /** Hands the built-in git's environment to the open panel's GitService
   *  (later ones get it from createGitService). */
  public static setExtraEnv(env: Record<string, string>): void {
    this.currentPanel?.gitService.setExtraEnv(env);
  }

  /** Directory for the persistent avatar cache (typically under globalStorage). */
  public static setAvatarCacheDir(dir: string): void {
    this.avatarCacheDir = dir;
  }

  private static globalState: vscode.Memento | undefined;
  public static setGlobalState(memento: vscode.Memento): void {
    MainPanel.globalState = memento;
  }

  private static readUiPrefs(): SavedUiPrefs {
    const stored = MainPanel.globalState?.get<Partial<SavedUiPrefs>>('gitGraphPlus.uiPrefs') ?? {};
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
    const svc = createGitService(repoPath);
    svc.setWarningHandler(() => {
      // A non-fatal git failure (stash log, uncommitted status, remote list...)
      // may leave the graph incomplete. Say so in the user's language; the raw
      // detail is already in the Git Graph+ output channel (logWarning).
      this.post({ type: 'error', payload: { message: t('backgroundTaskFailed') } });
    });
    svc.setFallbackEncoding(readDiffEncoding(repoPath));
    return svc;
  }

  private createFileWatcher(repoPath: string): FileWatcher {
    const watcher = new FileWatcher(
      repoPath,
      what => { runInBackground(this.onRepoChanged(what), 'refresh after a repo change'); },
      // Read through the current service, which a repo switch replaces along with this watcher.
      { ignoredPaths: paths => this.gitService.ignoredPaths(paths) },
    );
    watcher.enabled = readAutoRefresh();
    return watcher;
  }

  /**
   * Use VS Code's built-in Git extension as an authoritative source for repos
   * already discovered by the editor. The filesystem scanner below is still
   * useful as a fallback/supplement, but it intentionally has depth/ignore
   * limits and can miss repos that VS Code's SCM view already knows about.
   */
  private async getVsCodeGitRepoPaths(): Promise<string[]> {
    const api = await getBuiltinGitApi();
    return (api?.repositories ?? [])
      .map(repo => repo.rootUri?.fsPath)
      .filter((repoPath): repoPath is string => typeof repoPath === 'string' && repoPath.length > 0);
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

  /** mtime of the git config the posted link rules were read from. */
  private linkRulesConfigMtime: number | null = null;

  private configMtime(): Promise<number | null> {
    const { commonDir } = resolveGitDirs(this.repoPath);
    return stat(path.join(commonDir, 'config')).then(s => s.mtimeMs, () => null);
  }

  private async postCommitLinkRules(): Promise<void> {
    this.linkRulesConfigMtime = await this.configMtime();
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
    this.appearance = new PanelAppearance({
      post: msg => this.post(msg),
      webview: panel.webview,
      extensionUri,
      baseResourceRoots: () => MainPanel.baseResourceRoots(extensionUri),
    });

    this.fileWatcher = this.createFileWatcher(repoPath);
    this.disposables.push(this.fileWatcher);

    this.disposables.push(vscode.workspace.onDidChangeConfiguration(e => this.onConfigurationChanged(e)));

    // Light/high-contrast themes pick different icon variants; resend the kind.
    const colorThemeSub = vscode.window.onDidChangeActiveColorTheme?.(() => {
      this.appearance.postFileIconKind();
      runInBackground(this.appearance.postSyntaxTheme(), 'syntax theme load');
    });
    if (colorThemeSub) this.disposables.push(colorThemeSub);

    this.panel.webview.html = this.getHtmlForWebview(this.panel.webview);

    // The plain settings are posted now, and again on `webviewReady`:
    // messages that arrive before the webview script has attached its
    // listener are dropped, so on first open these could be lost. The ones
    // that read files or git (themes, link rules) wait for `webviewReady`
    // alone, so a panel open doesn't load them twice.
    this.postSettings();

    this.panel.webview.onDidReceiveMessage(
      (message: WebviewMessage) => this.handleMessage(message),
      null,
      this.disposables
    );

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    // Discover repos (including submodules) once on init
    runInBackground(this.sendRepoList(), 'repo discovery');
    this.maybeWriteCommitGraph();
  }

  private onConfigurationChanged(e: vscode.ConfigurationChangeEvent): void {
    for (const setting of changedWebviewSettings(key => e.affectsConfiguration(key))) {
      this.post(setting.message());
    }
    for (const reaction of configReactions(key => e.affectsConfiguration(key))) {
      switch (reaction) {
        case 'autoRefresh': this.fileWatcher.enabled = readAutoRefresh(); break;
        case 'locale': this.post({ type: 'setLocale', payload: { locale: MainPanel.resolveLocale() } }); break;
        case 'refresh': runInBackground(this.refreshAll(), 'refresh'); break;
        case 'commitLinkRules': runInBackground(this.postCommitLinkRules(), 'commit link rules'); break;
        case 'treeSettings': this.appearance.postTreeSettings(); break;
        case 'syntaxTheme': runInBackground(this.appearance.postSyntaxTheme(), 'syntax theme load'); break;
        case 'fileIconTheme': runInBackground(this.appearance.postFileIconTheme(), 'file icon theme load'); break;
        case 'timeout': this.gitService.setDefaultTimeout(readTimeoutMs()); break;
        // Applies to the next diff the user opens.
        case 'diffEncoding': this.gitService.setFallbackEncoding(readDiffEncoding(this.repoPath)); break;
      }
    }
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
      void vscode.window.showWarningMessage(t('noWorkspaceFolder'));
      return;
    }

    if (MainPanel.currentPanel) {
      // If a specific repo is requested, switch to it before revealing
      if (repoPathHint && !samePath(MainPanel.currentPanel.repoPath, repoPathHint)) {
        runInBackground(MainPanel.currentPanel.switchRepo(repoPathHint), 'repo switch');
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
   * NOTE: the sequence guards (`sequences`) are
   * intentionally NOT reset. They stay monotonic for the panel's lifetime and
   * are advanced on repo switches so any request still in flight against the old
   * repo cannot paint stale data over the current repo.
   */
  swapRepo(newPath: string): void {
    this.repoGeneration++;
    for (const guard of Object.values(this.sequences)) guard.invalidate();

    this.repoPath = newPath;
    this.gitService = this.createGitService(newPath);

    this.allConflictFiles = [];
    this.isFirstGetLog = true;
    // The old repo's "Load more" window says nothing about the new one.
    this.currentLimit = 0;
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
    this.fileWatcher = this.createFileWatcher(newPath);
    this.disposables.push(this.fileWatcher);

    MainPanel.onRepoChange?.(newPath);
    this.post({ type: 'repoChanged', payload: { what: 'repo' } });
    this.maybeWriteCommitGraph();
    // Commit links come from the new repo's origin.
    runInBackground(this.postCommitLinkRules(), 'commit link rules');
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

  postGrammar(requestId: string, languageId: string): Promise<void> {
    return this.appearance.postGrammar(requestId, languageId);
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
      runInBackground(current.switchRepo(repoPath).then(() => current.postRevealCommit(hash)), 'repo switch');
      return;
    }
    MainPanel.pendingReveal = hash;
    MainPanel.createOrShow(extensionUri, repoPath);
  }

  /**
   * Answer a conflict prediction request. A prediction is advisory: when it
   * fails the modal says it could not check, instead of an error toast (or
   * no answer, which would leave the modal checking forever). A request the
   * webview cancelled (its modal closed) gets no answer.
   */
  async postConflictPrediction(
    requestId: string | undefined,
    predict: (signal: AbortSignal) => Promise<ConflictPrediction>,
  ): Promise<void> {
    const abort = new AbortController();
    if (requestId) this.predictionAborts.set(requestId, abort);
    let result: ConflictPrediction;
    try {
      result = await predict(abort.signal);
    } catch (err) {
      logWarning('conflict prediction failed', err);
      result = { hasConflict: false, files: [], unknown: true };
    } finally {
      if (requestId) this.predictionAborts.delete(requestId);
    }
    if (abort.signal.aborted) return;
    this.post({ type: 'conflictPrediction', payload: { ...result, requestId } });
  }

  /** Stop a running conflict prediction: the modal that asked has closed. */
  cancelConflictPrediction(requestId: string): void {
    this.predictionAborts.get(requestId)?.abort();
  }

  /** Tell the webview an operation succeeded (closes its modal / progress). */
  postOperationComplete(operation: CompletedOperation): void {
    this.post({ type: 'operationComplete', payload: { operation } });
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
   * The branch filter with branches that no longer exist (deleted or renamed
   * since it was chosen) dropped, so `git log` doesn't fail on them and leave
   * the graph stuck; undefined once none is left. The pruned filter replaces
   * the stored one it came from.
   */
  async resolveBranchFilter(filter: string[] | undefined): Promise<string[] | undefined> {
    if (!filter || filter.length === 0) return filter;
    // If the check itself fails, keep the filter: the log reports the real error.
    const existing = await this.gitService.existingRefs(filter).catch(() => filter);
    if (existing.length === filter.length) return filter;
    const resolved = existing.length > 0 ? existing : undefined;
    if (this.currentBranchFilter === filter) this.currentBranchFilter = resolved;
    if (MainPanel.savedBranchFilter === filter) MainPanel.savedBranchFilter = resolved;
    return resolved;
  }

  /**
   * Run the graph's `git log` for a window of `limit` commits under the given
   * filters (branches that no longer exist dropped), with `alongside` read in
   * parallel. `current` is false when a newer log request was issued
   * meanwhile: getLog, refresh and Load more share one guard, so whichever
   * was asked last wins.
   */
  async readLog<T>(
    limit: number,
    remoteFilter: string[] | undefined,
    branchFilter: string[] | undefined,
    alongside: () => Promise<T>,
  ): Promise<{ fetched: Commit[]; filter: string[] | undefined; alongside: T; current: boolean }> {
    const seq = this.sequences.log.issue();
    const filter = await this.resolveBranchFilter(branchFilter);
    const [fetched, extra] = await Promise.all([
      this.gitService.log(graphLogOptions(limit, remoteFilter, filter)),
      alongside(),
    ]);
    return { fetched, filter, alongside: extra, current: this.sequences.log.isCurrent(seq) };
  }

  /** The logData payload for a fetched log cut to the `limit` window. */
  windowedLogPayload(
    fetched: Commit[],
    branches: BranchInfo[],
    remoteFilter: string[] | undefined,
    branchFilter: string[] | undefined,
    limit: number,
  ): CommitGraphData {
    const { commits, hasMore } = windowLog(fetched, limit);
    return this.buildLogPayload(commits, branches, hasMore, remoteFilter, branchFilter, limit);
  }

  /** Where the bisect stands, null outside one. On failure the banner just
   *  isn't shown, so the error is only logged. */
  readBisectState(): Promise<BisectState | null> {
    return this.gitService.bisectStatus().catch((err: unknown) => {
      logWarning('reading the bisect state failed', err);
      return null;
    });
  }

  /** A full commit hash shortened like git's `%h`, a full tag ref as its tag
   *  name; branch and tag names (and already-short hashes) as they are. */
  async abbrev(ref: string): Promise<string> {
    return isFullHash(ref) ? this.gitService.shortHash(ref) : tagNameOf(ref) ?? ref;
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
    if (MainPanel.pendingConflicts) {
      MainPanel.pendingConflicts = false;
      runInBackground(this.postConflicts(), 'conflict check');
    }
  }

  /** The settings the webview mirrors that are read from VS Code's config alone. */
  private postSettings(): void {
    // The html already carries the locale for the first paint; this also delivers homeDir.
    const locale = MainPanel.resolveLocale();
    this.post({ type: 'setLocale', payload: { locale, homeDir: homeDir() } });
    for (const setting of WEBVIEW_SETTINGS) this.post(setting.message());
    this.post({ type: 'setUiPrefs', payload: MainPanel.readUiPrefs() });
    this.appearance.postTreeSettings();
  }

  /** Every setting the webview mirrors, the loaded themes and link rules
   *  included; sent when the webview reports ready. */
  postInitialSettings(): void {
    this.postSettings();
    runInBackground(this.appearance.postFileIconTheme(), 'file icon theme load');
    runInBackground(this.appearance.postSyntaxTheme(), 'syntax theme load');
    runInBackground(this.postCommitLinkRules(), 'commit link rules');
  }

  /**
   * The filters a log loads with. Until the first getLog establishes this
   * session's filters, the ones a previous panel saved stand in for any the
   * request leaves unset: the first getLog applies them, and a refresh before
   * it (file watcher, repo auto-switch, config change) must too, or it shows
   * the whole unfiltered graph for a moment before the filtered one.
   */
  logFilters(remote: string[] | undefined, branches: string[] | undefined): { remote: string[] | undefined; branches: string[] | undefined } {
    if (!this.isFirstGetLog) return { remote, branches };
    return { remote: remote ?? MainPanel.savedRemoteFilter, branches: branches ?? MainPanel.savedBranchFilter };
  }

  /** A Gravatar (or the cached miss) for `email`, as a data URI. */
  fetchOnlineAvatar(email: string): Promise<string | null> {
    return MainPanel.getAvatarCache().get(email);
  }

  /** Merge changed diff/file-list view preferences into the saved ones. */
  saveUiPrefs(change: Partial<SavedUiPrefs>): void {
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
      await showAuthFailure(this.gitService, this.repoPath, msg => this.post(msg), err, message);
      return;
    }

    // Check if this is a merge/rebase conflict
    const opState = await this.postConflicts();
    if (opState) {
      // Only a command that stopped at a conflict it just hit is explained by
      // the conflict UI. Any other failure while one is unresolved (a checkout
      // git refuses, a diff that can't be read, a failed abort) still shows
      // its own error, or it would vanish behind the unchanged conflict view.
      const newConflict = err instanceof GitError && stoppedAtConflict(err.stderr, err.stdout);
      if (!newConflict) {
        this.post({ type: 'error', payload: { message: errorMessage, source: message.type } });
        return;
      }
      // Focus the Source Control sidebar so the user can resolve conflicts
      runInBackground(Promise.resolve(vscode.commands.executeCommand('workbench.view.scm')), 'focusing Source Control');
      // A rebase stops with HEAD on the commit it was applying: show it.
      await this.refreshAll('full', { revealHead: opState.type === 'rebase' });
    } else {
      this.post({
        type: 'error',
        payload: { message: errorMessage, source: message.type },
      });
    }
  }

  /** Open the conflict UI for the files that conflict now, if any, and
   *  say which operation stopped at them (null when nothing conflicts). */
  private async postConflicts(): Promise<{ type: OperationType | null } | null> {
    const conflictFiles = await this.gitService.getConflictFiles();
    if (conflictFiles.length === 0) return null;
    this.allConflictFiles = conflictFiles;
    const opState = await this.gitService.getOperationState();
    this.post({
      type: 'conflictData',
      // A conflicted `stash apply`/`pop` leaves unmerged files but no
      // operation state: it is resolved and continued like a merge.
      payload: { operation: opState.type ?? 'merge', files: conflictFileStatuses(conflictFiles, conflictFiles) },
    });
    return opState;
  }

  private static pendingConflicts = false;

  /** Show the conflict UI for an operation run outside the panel (a sidebar
   *  stash apply): the file watcher can't see a stash conflict, which leaves
   *  no operation state behind. Opens the panel if needed. */
  public static showConflictsWithPanel(extensionUri: vscode.Uri): void {
    if (MainPanel.currentPanel) {
      runInBackground(MainPanel.currentPanel.postConflicts(), 'conflict check');
    } else {
      MainPanel.pendingConflicts = true;
      MainPanel.createOrShow(extensionUri);
    }
  }

  private readonly refreshQueue = new RefreshQueue();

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
    const { payload, cache } = buildLogPayload(this.rawLog, this.graphView(), this.fullGraphCache, this.makeBranchColorResolver(), viewOnly);
    this.fullGraphCache = cache;
    return payload;
  }

  private graphView(): GraphView {
    return { collapsed: this.collapsedMerges, simplify: this.simplifyGraph };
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
    if (!this.rawLog) return;
    const view = this.graphView();
    unhideCommit(this.rawLog.commits, view, hash);
    this.simplifyGraph = view.simplify;
  }

  /**
   * @param scope 'full' (default) reloads the graph plus all ref data
   *   (branches/tags/remotes/stashes/worktrees) and the sidebar. 'status' is a
   *   working-tree/index edit: refs are unchanged, so it reloads only the log
   *   (for the uncommitted summary row) — skipping four git spawns and the
   *   sidebar refresh — and sends a logData message that leaves branchData as-is.
   */
  async refreshAll(scope: RefreshScope = 'full', options: { fromWatcher?: boolean; revealHead?: boolean } = {}): Promise<void> {
    if (!this.refreshQueue.tryStart(scope, options.revealHead === true)) return;
    const repoGeneration = this.repoGeneration;
    // Watcher events caused by the same git operation that triggered this refresh
    // would arrive ~immediately after; absorb them so they don't fire a second pass.
    // Not for a refresh the watcher started: the change it saw may still be
    // going on (a fetch writing ref after ref), and the watcher holds events
    // during its own cooldown instead.
    if (!options.fromWatcher) this.fileWatcher.suppress();
    // Whatever this refresh reacts to may have happened while a ref read was
    // running (the sidebar's, mid-rebase): read afresh instead of joining it.
    this.gitService.invalidateReads();
    try {
      const refreshLimit = this.currentLimit || readInitialCommitCount();
      const { remote: remoteFilter, branches: branchFilter } = this.logFilters(this.currentRemoteFilter, this.currentBranchFilter);

      const buildLogData = (fetched: Commit[], branches: BranchInfo[], filter: string[] | undefined) => {
        // Until the first getLog, mirror the graph view state it will restore.
        if (this.isFirstGetLog) this.restoreGraphState();
        return this.windowedLogPayload(fetched, branches, remoteFilter, filter, refreshLimit);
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
        const swap = swapUncommittedRow(raw.commits, row);
        if (swap.change === 'row') {
          const { commits } = swap;
          // The row stays, so the layout does too: send just the row instead
          // of re-laying out and re-posting the whole loaded log on every save.
          if (this.fullGraphCache?.raw === raw.commits) this.fullGraphCache = { raw: commits, data: this.fullGraphCache.data };
          this.rawLog = { ...raw, commits };
          this.post({ type: 'uncommittedRow', payload: { row: swap.row } });
        } else if (swap.change === 'log') {
          this.post({
            type: 'logData',
            payload: this.buildLogPayload(swap.commits, raw.branches, raw.hasMore, raw.remoteFilter, raw.branchFilter, raw.limit),
          });
        }
      } else if (scope === 'status') {
        // branches is still needed to colour the graph, but the rest of the ref
        // data and the sidebar can't have changed from a working-tree edit.
        const read = await this.readLog(refreshLimit, remoteFilter, branchFilter, () => this.gitService.branches());
        if (repoGeneration !== this.repoGeneration || !read.current) return;
        this.post({ type: 'logData', payload: buildLogData(read.fetched, read.alongside, read.filter) });
      } else {
        // Shares getLog's guard both ways: a Load more issued while this git log
        // runs supersedes it (otherwise the older, shorter window lands last and
        // shrinks the graph back), and this refresh supersedes an older getLog.
        const read = await this.readLog(refreshLimit, remoteFilter, branchFilter,
          () => Promise.all([this.fetchBranchData(), this.readBisectState()]));
        const [branchData, bisect] = read.alongside;
        if (repoGeneration !== this.repoGeneration) return;
        if (read.current) {
          // Send as single combined message to ensure atomic update
          this.post({
            type: 'fullRefresh',
            payload: {
              logData: buildLogData(read.fetched, branchData.branches, read.filter),
              branchData,
              ...(options.revealHead ? { revealHead: true } : {}),
            },
          });
        } else {
          // A newer getLog owns the graph; the ref data is still fresh.
          this.post({ type: 'branchData', payload: branchData });
        }
        // A bisect started, advanced or reset in a terminal moves HEAD, which
        // lands here: keep the banner in step with the repository.
        this.post({ type: 'bisectState', payload: { state: bisect } });
        MainPanel.onSidebarRefresh?.(branchData, this.repoPath);
      }
    } catch (err) {
      logWarning('refresh failed', err);
      if (repoGeneration === this.repoGeneration && err instanceof GitError && /not a git repository/.test(err.stderr)) {
        try { this.post({ type: 'notGitRepo' }); } catch { /* panel disposed */ }
      }
    } finally {
      const next = this.refreshQueue.finish();
      if (next) {
        // Whatever asked for it, a queued pass absorbs nothing: an operation's
        // refresh already ran, and dropping changes here could lose a real one.
        runInBackground(this.refreshAll(next.scope, { fromWatcher: true, revealHead: next.revealHead }), 'refresh');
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
    runInBackground(this.gitService.ensureCommitGraph(), 'commit-graph write');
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
        runInBackground(this.refreshAll(), 'refresh');
      }

      this.post({
        type: 'repoList',
        payload: { repos, active },
      });
    } catch (err) {
      // The dropdown keeps the last list it had; say why it didn't update.
      logWarning('listing the repositories failed', err);
    }
  }

  private async onRepoChanged(what: RepoChange): Promise<void> {
    if (what === 'status' && this.lfsData) this.lfsData.filesStale = true;
    else this.lfsData = null;
    this.post({
      type: 'repoChanged',
      payload: { what },
    });

    if (shouldRefreshGraph(what)) {
      // A pure working-tree/index edit ('status') only affects the log's
      // uncommitted row — refs, remotes and the sidebar are untouched — so do a
      // log-only partial refresh. 'unknown' stays full to be safe.
      await this.refreshAll(what === 'status' ? 'status' : 'full', { fromWatcher: true });
    }
    // Commit-link rules derive from the remote URL, which a working-tree edit
    // can't change; only re-derive when the config file did (a ref change
    // such as a commit or fetch leaves it alone, and re-reading it costs a git call).
    if (what !== 'status' && (await this.configMtime()) !== this.linkRulesConfigMtime) {
      runInBackground(this.postCommitLinkRules(), 'commit link rules');
    }

    const state = await readConflictState(this.gitService, this.repoPath, this.allConflictFiles);
    switch (state.kind) {
      case 'conflict':
        // New or updated conflict (merge/rebase started externally or in progress).
        this.allConflictFiles = state.known;
        this.post({ type: 'conflictData', payload: { operation: state.operation, files: state.files } });
        break;
      case 'rebasePaused':
        this.post({ type: 'operationPaused', payload: { operation: 'rebase' } });
        break;
      case 'ended':
        // Completed or aborted elsewhere: dismiss the conflict UI.
        this.allConflictFiles = [];
        this.postOperationComplete('merge');
        break;
      case 'none':
        break;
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
    MainPanel.pendingConflicts = false;
    MainPanel.currentPanel = undefined;
    for (const abort of this.predictionAborts.values()) abort.abort();
    this.panel.dispose();
    while (this.disposables.length) {
      const disposable = this.disposables.pop();
      if (disposable) {
        disposable.dispose();
      }
    }
  }
}

/** A CSP script nonce: unguessable, so from a cryptographic source. */
function getNonce(): string {
  return randomBytes(16).toString('base64');
}
