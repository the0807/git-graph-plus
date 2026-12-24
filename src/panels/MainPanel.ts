import * as vscode from 'vscode';
import { createPanelSequences } from './panel-sequences';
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
import { buildLogPayload, canSwapUncommittedRow, unhideCommit, type GraphView, type LayoutCache, type RawLog } from './log-payload';
import { swapUncommittedRow, windowLog } from '../git/log-window';
import type { BranchData, BranchInfo, Commit, CommitGraphData, BisectState, ConflictPrediction, OperationType, RepoChange, SavedUiPrefs } from '../git/types';
import { resolveUiPrefs } from '../utils/ui-prefs';
import { compileBranchColorRules, makeBranchColorResolver } from '../git/branch-color-resolver';
import { getBuiltinGitApi } from '../services/vscode-git-bridge';
import { createGitService } from '../services/git-service-factory';
import { createRepoWatcher, type RepoWatcher } from '../services/repo-watcher';
import { AvatarCache } from '../services/avatar-cache';
import { shouldRefreshGraph } from '../services/file-watcher-helpers';
import { withRepo } from '../utils/repo-list';
import { canonicalFsPath } from '../utils/fs-path';
import { LfsCache } from './lfs-cache';
import { RepoDiscoveryService, RepoInfo } from '../services/repo-discovery';
import type { WebviewMessage, ExtensionMessage, ShowModalPayload, CompletedOperation } from '../utils/message-bus';
import { resolveCommitLinkRules, type LinkRule } from '../git/commit-link-rules';
import {
  resolveRepoRelativePath as resolveRepoRelativePathUtil,
  assertSafeArgPath as assertSafeArgPathUtil,
} from '../utils/path-validation';
import { homeDir } from '../utils/home';
import { MESSAGE_HANDLERS, type PanelContext } from './handlers';
import { pinnedToRepo } from './repo-pinned';
import { WaitingRequests, type PanelRequests, type RevealRequest } from './panel-requests';
import { PanelAppearance, fileIconRoots } from './panel-appearance';
import { t } from '../utils/l10n';
import { HOST_FEATURES, WEBVIEW_SETTINGS, changedWebviewSettings } from './webview-settings';
import { webviewCsp } from '../utils/webview-csp';
import { runInBackground } from '../utils/background';
import { logWarning } from '../utils/log';
import { isFullHash } from '../git/commit-hash';
import { hostActions } from '../host/host-actions';
import { shortRefName } from '../git/ref-names';

/** Messages that move HEAD, in one step or several, and can put uncommitted
 *  changes back after it (`checkout --merge`, an autostash). git exits 0 even
 *  when those conflict, so the conflict is looked for after a success too; and
 *  a failure can come after a step that worked (a pull after the checkout), so
 *  the graph is refreshed then as well. */
const HEAD_MOVING: ReadonlySet<WebviewMessage['type']> = new Set<WebviewMessage['type']>([
  'checkout', 'createBranch', 'fastForward', 'pull', 'merge', 'rebase', 'interactiveRebase', 'dragRebase', 'dragMerge',
  'continueOperation',
]);

const abbrevRef = async (git: GitService, ref: string): Promise<string> =>
  isFullHash(ref) ? git.shortHash(ref) : shortRefName(ref);

/** Which panel serves a request from outside the panels (the sidebar). */
export interface PanelHost {
  /** The open panel to use for a repository; it may still show another. */
  find(repoPath: string): MainPanel | undefined;
  /** The open panels to refresh after a change in a repository. */
  showing(repoPath: string): MainPanel[];
  /** Open a panel on a repository `find` has none for. */
  open(extensionUri: vscode.Uri, repoPath: string): void;
}

export class MainPanel {
  public static currentPanel: MainPanel | undefined;
  /** VS Code has the one panel, moved to the repository asked for. */
  private static panelHost: PanelHost = {
    find: () => MainPanel.currentPanel,
    showing: () => (MainPanel.currentPanel ? [MainPanel.currentPanel] : []),
    open: (extensionUri, repoPath) => MainPanel.createOrShow(extensionUri, repoPath),
  };
  public static setPanelHost(host: PanelHost): void {
    MainPanel.panelHost = host;
  }
  private static readonly waiting = new WaitingRequests();
  private readonly requests: PanelRequests;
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
  private repoWatcher: RepoWatcher;
  private disposables: vscode.Disposable[] = [];
  allConflictFiles: string[] = [];
  /** Whether the webview was told of an operation paused without a conflict. */
  private pauseShown = false;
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
  /** Changes on every repo switch: a read that started under another value
   *  is the old repo's and must not show. */
  get repoToken(): number { return this.repoGeneration; }
  /** One stale-response guard per kind of request (see SequenceGuard).
   *  Selecting a commit (its file list) and selecting a file (that file's
   *  diff) are separate axes, so a file request must not invalidate a pending
   *  commit-files request and vice versa. */
  readonly sequences = createPanelSequences();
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

  /** Posts LFS file status (local) and lock status (lock server). */
  async postLfsData(fresh = false): Promise<void> {
    const repoGeneration = this.repoGeneration;
    const data = await this.lfsCache.get(this.gitService, fresh);
    // A repo switch during the read: the old repo's answer must not show.
    if (this.repoGeneration !== repoGeneration) return;
    this.post({ type: 'lfsData', payload: data });
  }

  private readonly lfsCache = new LfsCache();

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
    return resolveUiPrefs(MainPanel.globalState?.get<unknown>('gitGraphPlus.uiPrefs'));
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

  private createRepoWatcher(repoPath: string): RepoWatcher {
    const { panel } = this;
    const watcher = createRepoWatcher(
      repoPath,
      what => { runInBackground(this.onRepoChanged(what), 'refresh after a repo change'); },
      // Read through the current service, which a repo switch replaces along with this watcher.
      {
        ignoredPaths: paths => this.gitService.ignoredPaths(paths),
        visibility: { get visible() { return panel.visible; }, onChange: listener => panel.onDidChangeViewState(listener) },
      },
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

  private async configMtime(): Promise<number | null> {
    const { repoHost } = this.gitService;
    const { commonDir } = await repoHost.gitDirs(this.repoPath);
    return (await repoHost.stat(repoHost.path.join(commonDir, 'config')))?.mtimeMs ?? null;
  }

  private async postCommitLinkRules(): Promise<void> {
    const repoGeneration = this.repoGeneration;
    const mtime = await this.configMtime();
    const rules = await this.getCommitLinkRules();
    // A repo switch during the reads: the old origin's rules must not land
    // after the new repo's.
    if (this.repoGeneration !== repoGeneration) return;
    this.linkRulesConfigMtime = mtime;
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
    this.requests = MainPanel.waiting.claim(repoPath);
    this.gitService = this.createGitService(repoPath);
    this.appearance = new PanelAppearance({
      post: msg => this.post(msg),
      webview: panel.webview,
      extensionUri,
      baseResourceRoots: () => MainPanel.baseResourceRoots(extensionUri),
    });

    this.repoWatcher = this.createRepoWatcher(repoPath);
    this.disposables.push(this.repoWatcher);

    this.disposables.push(vscode.workspace.onDidChangeConfiguration(e => this.onConfigurationChanged(e)));

    // Light/high-contrast themes pick different icon variants; resend the kind.
    const colorThemeSub = vscode.window.onDidChangeActiveColorTheme?.(() => {
      this.appearance.postFileIconKind();
      runInBackground(this.appearance.postSyntaxTheme(), 'syntax theme load');
    });
    if (colorThemeSub) this.disposables.push(colorThemeSub);

    const previewSub = hostActions().preview?.onDidChange(() => { this.post(HOST_FEATURES.message()); });
    if (previewSub) this.disposables.push(previewSub);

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
        case 'autoRefresh': this.repoWatcher.enabled = readAutoRefresh(); break;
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

    MainPanel.currentPanel = MainPanel.openPanel(panel, extensionUri, repoPath);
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
    MainPanel.currentPanel = MainPanel.openPanel(panel, extensionUri, repoPath);
  }

  /** Show a repository in `panel`, apart from `currentPanel` and the view
   *  state it saves. The Orca plugin has one such panel per graph tab. */
  public static openPanel(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, repoPath: string): MainPanel {
    // Set tab icon (light bg → dark icon, dark bg → light icon)
    panel.iconPath = {
      light: vscode.Uri.joinPath(extensionUri, 'resources', 'icon-light.svg'),
      dark: vscode.Uri.joinPath(extensionUri, 'resources', 'icon-dark.svg'),
    };
    return new MainPanel(panel, extensionUri, repoPath);
  }

  public async postRefresh(): Promise<void> {
    await this.refreshAll();
  }

  /** Refresh the graph after a change made in `repoPath` from outside it. */
  public static async refreshShowing(repoPath: string): Promise<void> {
    await Promise.all(MainPanel.panelHost.showing(repoPath).map(panel => panel.postRefresh()));
  }

  /** The webview was running before this panel was made for it (a tab that
   *  reconnects), so it won't say that it mounted. */
  public resumeMounted(): void {
    this.processPendingModal();
    this.processPendingReveal();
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
  private swapRepo(newPath: string): void {
    this.repoGeneration++;
    for (const guard of Object.values(this.sequences)) guard.invalidate();
    // A modal's merge-tree prediction for the old repo: stop the git work too.
    for (const abort of this.predictionAborts.values()) abort.abort();

    this.repoPath = newPath;
    this.gitService = this.createGitService(newPath);

    this.allConflictFiles = [];
    this.pauseShown = false;
    this.isFirstGetLog = true;
    // The old repo's "Load more" window says nothing about the new one.
    this.currentLimit = 0;
    this.currentRemoteFilter = undefined;
    this.currentBranchFilter = undefined;
    // Collapsed merges are hashes of the old repo; Simplify is a view mode and stays.
    this.collapsedMerges.clear();
    this.rawLog = null;
    this.fullGraphCache = null;

    const oldWatcher = this.repoWatcher;
    oldWatcher.dispose();
    const oldIdx = this.disposables.indexOf(oldWatcher);
    if (oldIdx >= 0) { this.disposables.splice(oldIdx, 1); }
    this.repoWatcher = this.createRepoWatcher(newPath);
    this.disposables.push(this.repoWatcher);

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
    this.cachedRepos = withRepo(this.cachedRepos, this.repoPath);

    this.post({
      type: 'repoList',
      payload: { repos: this.cachedRepos, active: this.repoPath },
    });

    await this.refreshAll();
    // The webview dropped the old repo's conflict banner with the repo list.
    await this.syncConflictState();
  }

  public postShowModal(payload: ShowModalPayload): void {
    this.panel.reveal();
    this.post({ type: 'showModal', payload });
  }

  /** Whether the webview has mounted (its first getBranches came in); until
   *  then a message posted to it is lost. */
  private webviewMounted = false;

  /** Show a modal in the graph of `repoPath` (the repo the sidebar shows),
   *  opening the panel there, or moving it there, first. */
  public static showModalWithPanel(extensionUri: vscode.Uri, repoPath: string, payload: ShowModalPayload): void {
    MainPanel.deliverToPanel(extensionUri, repoPath, panel => panel.postShowModal(payload), requests => {
      requests.modal = payload;
    });
  }

  /**
   * Run `deliver` on the panel once it shows `repoPath`: right away when it
   * does, after a repo switch when it shows another, or, with no panel,
   * `pend` keeps it for the panel opened on `repoPath` to show when its
   * webview is ready. Opening without the repo would land on the active
   * editor's folder instead of the repo the sidebar shows.
   */
  private static deliverToPanel(
    extensionUri: vscode.Uri, repoPath: string, deliver: (panel: MainPanel) => unknown, pend: (requests: PanelRequests) => void,
  ): void {
    const current = MainPanel.panelHost.find(repoPath);
    if (current && !current.webviewMounted) {
      // The webview script isn't listening yet and would drop the message:
      // queue it for the getBranches its mount sends.
      pend(current.requests);
      if (!samePath(current.repoPath, repoPath)) runInBackground(current.switchRepo(repoPath), 'repo switch');
      return;
    }
    if (current && samePath(current.repoPath, repoPath)) {
      runInBackground(Promise.resolve(deliver(current)), 'panel request');
      return;
    }
    if (current) {
      current.panel.reveal();
      runInBackground(current.switchRepo(repoPath).then(() => deliver(current)), 'repo switch');
      return;
    }
    pend(MainPanel.waiting.for(repoPath));
    MainPanel.panelHost.open(extensionUri, repoPath);
  }

  private static baseResourceRoots(extensionUri: vscode.Uri): vscode.Uri[] {
    return [
      vscode.Uri.joinPath(extensionUri, 'webview-ui', 'dist'),
      vscode.Uri.joinPath(extensionUri, 'node_modules', '@vscode', 'codicons', 'dist'),
      ...fileIconRoots(extensionUri),
    ];
  }

  postGrammar(requestId: string, languageId: string): Promise<void> {
    return this.appearance.postGrammar(requestId, languageId);
  }

  /**
   * Show `hash` in the graph with the details panel on its Changes tab
   * (sidebar stash click). An open panel on the same repo gets it right away;
   * otherwise it is queued and sent once the (new or switched) webview has
   * loaded, so the reveal can find the commit in the normal graph first.
   */
  public static revealInGraph(extensionUri: vscode.Uri, repoPath: string, hash: string, options: Omit<RevealRequest, 'hash'> = {}): void {
    const reveal = { hash, ...options };
    MainPanel.panelHost.find(repoPath)?.panel.reveal();
    MainPanel.deliverToPanel(extensionUri, repoPath, panel => panel.postRevealCommit(reveal), requests => {
      requests.reveal = reveal;
    });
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
  private async resolveBranchFilter(filter: string[] | undefined): Promise<string[] | undefined> {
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
    return abbrevRef(this.gitService, ref);
  }

  private postRevealCommit(reveal: RevealRequest): void {
    this.post({ type: 'revealCommit', payload: { ...reveal, detailsTab: 'changes' } });
  }

  processPendingReveal(): void {
    const { reveal } = this.requests;
    if (reveal) {
      this.requests.reveal = null;
      this.postRevealCommit(reveal);
    }
  }

  public processPendingModal(): void {
    this.webviewMounted = true;
    const payload = this.requests.modal;
    if (payload) {
      this.requests.modal = null;
      this.post({ type: 'showModal', payload });
    }
    // The webview asks for branches when it mounts and on a manual refresh.
    // The watcher only sees a conflict happen: one a terminal merge or rebase
    // left while the panel was closed has to be read here.
    const conflicts = this.requests.conflicts ? this.postConflicts() : this.syncConflictState();
    this.requests.conflicts = false;
    runInBackground(conflicts, 'conflict check');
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
    // The change comes from the webview: a value that isn't a known one is ignored.
    runInBackground(
      Promise.resolve(MainPanel.globalState?.update('gitGraphPlus.uiPrefs', resolveUiPrefs(change, MainPanel.readUiPrefs()))),
      'saving UI preferences',
    );
  }

  private async handleMessage(message: WebviewMessage): Promise<void> {
    const { gitService, repoPath, repoGeneration } = this;
    const left = () => this.repoGeneration !== repoGeneration;
    const ctx = pinnedToRepo(this, {
      gitService,
      repoPath,
      abbrev: ref => abbrevRef(gitService, ref),
      resolveRepoRelativePath: (rel, op) => resolveRepoRelativePathUtil(repoPath, rel, op),
    }, left);
    try {
      // Narrowed per message type in the table; TypeScript can't relate the
      // looked-up handler to this message's type, hence the cast.
      const handler = MESSAGE_HANDLERS[message.type] as (ctx: PanelContext, message: WebviewMessage) => Promise<void> | void;
      await handler(ctx, message);
      if (HEAD_MOVING.has(message.type) && !left()) await this.postConflicts();
    } catch (err: unknown) {
      if (left()) await this.reportErrorOfLeftRepo(err, message, ctx);
      else await this.handleOperationError(err, message);
    }
    // The end of an operation in the repository it left also dismisses the
    // conflict shown for the current one.
    if (left() && message.type !== 'switchRepo') await this.syncConflictState();
  }

  /** A failure in a repository the panel no longer shows: only what went
   *  wrong is told, as its conflict or missing repository isn't on screen. */
  private async reportErrorOfLeftRepo(err: unknown, message: WebviewMessage, ctx: PanelContext): Promise<void> {
    if (err instanceof GitError && isAuthFailure(err.stderr)) {
      await showAuthFailure(ctx.gitService, ctx.repoPath, msg => this.post(msg), err, message);
      return;
    }
    this.post({ type: 'error', payload: { message: errorMessageOf(err), source: message.type } });
  }

  /** Report a failed message handler: a non-repo, an auth failure (with a
   *  hint), a merge/rebase conflict (opens the conflict UI) or a plain error. */
  private async handleOperationError(err: unknown, message: WebviewMessage): Promise<void> {
    const errorMessage = errorMessageOf(err);

    // Detect non-git-repo errors early to avoid unnecessary follow-up git calls
    if (isNotGitRepo(err)) {
      this.post({ type: 'notGitRepo' });
      return;
    }

    // Authentication failures get a hint for the remote's transport.
    if (err instanceof GitError && isAuthFailure(err.stderr)) {
      await showAuthFailure(this.gitService, this.repoPath, msg => this.post(msg), err, message);
      return;
    }

    // Check if this is a merge/rebase conflict. When even that check fails
    // (a timeout, say), the original error is still the one to report.
    const opState = await this.postConflicts().catch((checkErr: unknown) => {
      logWarning('conflict check after a failed operation failed', checkErr);
      return null;
    });
    if (opState) {
      // Only a command that stopped at a conflict it just hit is explained by
      // the conflict UI. Any other failure while one is unresolved (a checkout
      // git refuses, a diff that can't be read, a failed abort) still shows
      // its own error, or it would vanish behind the unchanged conflict view.
      const newConflict = err instanceof GitError && stoppedAtConflict(err.stderr, err.stdout);
      if (!newConflict) {
        this.post({ type: 'error', payload: { message: errorMessage, source: message.type } });
        if (HEAD_MOVING.has(message.type)) await this.refreshAll();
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
      if (HEAD_MOVING.has(message.type)) await this.refreshAll();
      // A cherry-pick can stop without a conflict (nothing left to commit):
      // offer to continue or abort it.
      if (message.type === 'cherryPick') await this.syncConflictState();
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
      payload: { operation: opState.type ?? 'local-changes', files: conflictFileStatuses(conflictFiles, conflictFiles) },
    });
    return opState;
  }

  /** Show the conflict UI for an operation run outside the panel (a sidebar
   *  stash apply): the file watcher can't see a stash conflict, which leaves
   *  no operation state behind. Opens the panel if needed. */
  public static showConflictsWithPanel(extensionUri: vscode.Uri, repoPath: string): void {
    MainPanel.deliverToPanel(extensionUri, repoPath, panel => panel.postConflicts(), requests => {
      requests.conflicts = true;
    });
  }

  private readonly refreshQueue = new RefreshQueue();
  /** Settles when the pass queued behind the running refresh has run. */
  private queuedPassDone: { promise: Promise<void>; resolve: () => void } | null = null;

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
    // Watcher events caused by the same git operation that triggered this refresh
    // would arrive ~immediately after; absorb them so they don't fire a second pass.
    // Also when this refresh only joins the queued pass: that pass reads the
    // refs after the operation wrote them. Not for a refresh the watcher
    // started: the change it saw may still be going on (a fetch writing ref
    // after ref), and the watcher holds events during its own cooldown instead.
    if (!options.fromWatcher) this.repoWatcher.suppress();
    if (!this.refreshQueue.tryStart(scope, options.revealHead === true)) {
      // Merged into the pass queued behind the running one: settle when that
      // pass has posted, so a caller's follow-up (a reveal after a repo
      // switch) sees the data it asked for, not the running pass's.
      if (!this.queuedPassDone) {
        let resolve!: () => void;
        const promise = new Promise<void>(r => { resolve = r; });
        this.queuedPassDone = { promise, resolve };
      }
      return this.queuedPassDone.promise;
    }
    const repoGeneration = this.repoGeneration;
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
      if (
        scope === 'status' && !this.isFirstGetLog
        && canSwapUncommittedRow(raw, { limit: this.currentLimit, remoteFilter, branchFilter })
      ) {
        // Only the "Uncommitted changes" row can appear, disappear or change
        // its count: swap it into the last loaded log.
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
      if (repoGeneration === this.repoGeneration && isNotGitRepo(err)) {
        try { this.post({ type: 'notGitRepo' }); } catch { /* panel disposed */ }
      }
    } finally {
      const next = this.refreshQueue.finish();
      const waiting = this.queuedPassDone;
      this.queuedPassDone = null;
      if (next) {
        // Whatever asked for it, a queued pass absorbs nothing: an operation's
        // refresh already ran, and dropping changes here could lose a real one.
        runInBackground(
          this.refreshAll(next.scope, { fromWatcher: true, revealHead: next.revealHead }).finally(() => waiting?.resolve()),
          'refresh',
        );
      } else {
        waiting?.resolve();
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
    const repoGeneration = this.repoGeneration;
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
      // Closed meanwhile: a swap would start a watcher nothing disposes of.
      if (this.disposed) return;
      // One path format for the list and the active repo, or the membership
      // check below and the webview's dropdown lookup fall back to repos[0].
      let repos = discovered.map(r => ({ ...r, path: canonicalFsPath(r.path) }));
      // A switch during the scan (the Source Control view picked a repo the
      // scan doesn't reach) stands: keep its repo in the list, don't swap away.
      const switched = this.repoGeneration !== repoGeneration;
      if (switched) repos = withRepo(repos, this.repoPath);
      this.cachedRepos = repos;

      let active = canonicalFsPath(this.repoPath);
      this.repoPath = active;
      if (!switched && repos.length > 0 && !repos.some(r => samePath(r.path, active))) {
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
    this.lfsCache.onRepoChanged(what);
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

    await this.syncConflictState();
  }

  /** Show, update or dismiss the conflict UI from what the repository holds
   *  now, for a merge, rebase, ... started or ended outside the panel. */
  private async syncConflictState(): Promise<void> {
    const repoGeneration = this.repoGeneration;
    const state = await readConflictState(this.gitService, this.repoPath, this.allConflictFiles);
    // Read for a repo the panel has since left.
    if (repoGeneration !== this.repoGeneration) return;
    switch (state.kind) {
      case 'conflict':
        // New or updated conflict (merge/rebase started externally or in progress).
        this.allConflictFiles = state.known;
        this.pauseShown = false;
        this.post({ type: 'conflictData', payload: { operation: state.operation, files: state.files } });
        break;
      case 'paused':
        this.allConflictFiles = [];
        this.pauseShown = true;
        this.post({ type: 'operationPaused', payload: { operation: state.operation } });
        break;
      case 'ended':
        // Completed or aborted elsewhere: dismiss the conflict UI.
        this.allConflictFiles = [];
        this.pauseShown = false;
        this.postOperationComplete('merge');
        break;
      case 'none':
        // The pause it showed was continued or aborted elsewhere.
        if (this.pauseShown) this.postOperationComplete('merge');
        this.pauseShown = false;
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
    if (MainPanel.currentPanel === this) this.leaveCurrent();
    for (const abort of this.predictionAborts.values()) abort.abort();
    this.panel.dispose();
    while (this.disposables.length) {
      const disposable = this.disposables.pop();
      if (disposable) {
        disposable.dispose();
      }
    }
  }

  /** Save the view state for the next `currentPanel`. */
  private leaveCurrent(): void {
    MainPanel.savedRemoteFilter = this.currentRemoteFilter;
    MainPanel.savedBranchFilter = this.currentBranchFilter;
    MainPanel.savedSimplifyGraph = this.simplifyGraph;
    MainPanel.savedCollapsedMerges = [...this.collapsedMerges];
    MainPanel.currentPanel = undefined;
  }
}

/** A CSP script nonce: unguessable, so from a cryptographic source. */
function getNonce(): string {
  return randomBytes(16).toString('base64');
}

/** Git refused because the folder isn't (or is no longer) a repository. */
function isNotGitRepo(err: unknown): boolean {
  return err instanceof GitError && /not a git repository/.test(err.stderr);
}
