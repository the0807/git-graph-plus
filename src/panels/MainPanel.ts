import * as vscode from 'vscode';
import { createPanelSequences } from './panel-sequences';
import { GitService } from '../git/git-service';
import { configReactions } from './config-reactions';
import type { RefreshOptions, RefreshScope } from './refresh-queue';
import { samePath } from '../utils/path';
import { readTimeoutMs, readDiffEncoding, readAutoWriteCommitGraph, readAutoRefresh, readBranchColorsSetting } from '../utils/config';
import type { BranchData, RepoChange, SavedUiPrefs } from '../git/types';
import { compileBranchColorRules, makeBranchColorResolver } from '../git/branch-color-resolver';
import { createGitService } from '../services/git-service-factory';
import { createRepoWatcher, type RepoWatcher } from '../services/repo-watcher';
import { refreshScopeFor } from '../services/file-watcher-helpers';
import { LfsCache } from './lfs-cache';
import { LogSender } from '../utils/log-transfer';
import type { WebviewMessage, ExtensionMessage, ShowModalPayload, CompletedOperation } from '../utils/message-bus';
import {
  resolveRepoRelativePath as resolveRepoRelativePathUtil,
  assertSafeArgPath as assertSafeArgPathUtil,
} from '../utils/path-validation';
import { homeDir } from '../utils/home';
import { defaultRepoPath } from './default-repo-path';
import { abbrevRef, dispatchMessage } from './message-dispatch';
import { ConflictPredictions } from './conflict-predictions';
import { ConflictView } from './conflict-view';
import { GraphLog, type SavedGraph } from './graph-log';
import { PanelAttention } from './panel-attention';
import { baseResourceRoots, panelHtml, resolveLocale } from './panel-html';
import { PanelLinkRules } from './panel-link-rules';
import { PanelPipelines } from './panel-pipelines';
import { PanelPullRequests } from './panel-pull-requests';
import { PanelRefresh } from './panel-refresh';
import { PanelRemoteTags } from './panel-remote-tags';
import { PanelRepos } from './panel-repos';
import { WaitingRequests, type PanelRequests, type RevealRequest } from './panel-requests';
import { panelStorage } from './panel-storage';
import { PanelAppearance } from './panel-appearance';
import { PanelWorktreeChanges } from './panel-worktree-changes';
import { t } from '../utils/l10n';
import { HOST_FEATURES, WEBVIEW_SETTINGS, changedWebviewSettings } from './webview-settings';
import { runInBackground } from '../utils/background';
import { hostActions } from '../host/host-actions';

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
  /** What the last `currentPanel` left for the next one. */
  private static savedGraph: SavedGraph = { simplify: false, collapsedMerges: [] };

  readonly panel: vscode.WebviewPanel;
  repoPath: string;
  gitService: GitService;
  private repoWatcher: RepoWatcher;
  private disposables: vscode.Disposable[] = [];
  private repoGeneration = 0;
  /** Changes on every repo switch: a read that started under another value
   *  is the old repo's and must not show. */
  get repoToken(): number { return this.repoGeneration; }
  /** One stale-response guard per kind of request (see SequenceGuard).
   *  Selecting a commit (its file list) and selecting a file (that file's
   *  diff) are separate axes, so a file request must not invalidate a pending
   *  commit-files request and vice versa. */
  readonly sequences = createPanelSequences();
  /** What the webview has of the logs. */
  readonly logs = new LogSender();
  disposed = false;
  private readonly appearance: PanelAppearance;
  readonly attention: PanelAttention;
  readonly graph: GraphLog;
  readonly repos: PanelRepos;
  readonly conflicts: ConflictView;
  readonly predictions: ConflictPredictions;
  readonly pipelines: PanelPipelines;
  readonly pullRequests: PanelPullRequests;
  readonly remoteTags: PanelRemoteTags;
  readonly worktreeChanges: PanelWorktreeChanges;
  private readonly refresh: PanelRefresh;
  private readonly linkRules: PanelLinkRules;
  /** What the last refresh read; null once that may be another repository's. */
  private refsRead: BranchData | null = null;
  /** The files of the conflict on screen. Set here rather than in `conflicts`,
   *  so a handler whose repository the panel left can't (see pinnedToRepo). */
  set allConflictFiles(files: string[]) { this.conflicts.files = files; }
  public static onSidebarRefresh: ((data: BranchData, repoPath: string) => void) | null = null;
  /** The refs changed in a repository whose graph doesn't read them for now. */
  public static onRefsUnread: ((repoPath: string) => void) | null = null;
  public static onRepoChange: ((repoPath: string) => void) | null = null;

  /** Safe postMessage: drops messages after disposal and swallows the throw
   *  that VS Code raises if the underlying webview has gone away. Use this
   *  in every async path that may resolve after the user closes the panel. */
  post(msg: ExtensionMessage): void {
    if (this.disposed) return;
    const sent = this.logs.pack(msg);
    try {
      void this.panel.webview.postMessage(sent);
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
    panelStorage.setAvatarCacheDir(dir);
  }

  public static setGlobalState(memento: vscode.Memento): void {
    panelStorage.setGlobalState(memento);
  }

  resolveRepoRelativePath(rel: unknown, op: string): string {
    return resolveRepoRelativePathUtil(this.repoPath, rel, op);
  }

  assertSafeArgPath(p: unknown, op: string): string {
    return assertSafeArgPathUtil(p, op);
  }

  createGitService(repoPath: string): GitService {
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

  makeBranchColorResolver(): (name: string) => string | undefined {
    return makeBranchColorResolver(compileBranchColorRules(readBranchColorsSetting()));
  }

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    repoPath: string
  ) {
    this.panel = panel;
    this.repoPath = repoPath;
    this.requests = MainPanel.waiting.claim(repoPath);
    this.gitService = this.createGitService(repoPath);
    this.appearance = new PanelAppearance({
      post: msg => this.post(msg),
      webview: panel.webview,
      extensionUri,
      baseResourceRoots: () => baseResourceRoots(extensionUri),
    });

    this.attention = new PanelAttention(panel.visible);
    this.graph = new GraphLog(this);
    this.repos = new PanelRepos(this);
    this.conflicts = new ConflictView(this);
    this.predictions = new ConflictPredictions(msg => this.post(msg));
    this.refresh = new PanelRefresh(this);
    this.linkRules = new PanelLinkRules(this);
    this.pipelines = new PanelPipelines(this);
    this.pullRequests = new PanelPullRequests(this, this.pipelines.connections);
    this.remoteTags = new PanelRemoteTags(this);
    this.worktreeChanges = new PanelWorktreeChanges(this);
    this.disposables.push(this.pipelines, this.pullRequests, this.worktreeChanges, panel.onDidChangeViewState(() => {
      const missed = this.attention.onVisibility(panel.visible);
      if (missed) runInBackground(this.showRepoChange(missed), 'refresh after repo changes');
      this.pipelines.onVisibility();
      this.pullRequests.onVisibility();
      this.worktreeChanges.onVisibility();
    }));

    this.repoWatcher = this.createRepoWatcher(repoPath);
    this.disposables.push(this.repoWatcher);

    this.disposables.push(vscode.workspace.onDidChangeConfiguration(e => this.onConfigurationChanged(e)));

    const windowSub = vscode.window.onDidChangeWindowState?.(({ focused }) => {
      const back = this.attention.onWindowFocus(focused);
      if (focused) this.pullRequests.onWindowFocus();
      if (!back) return;
      this.pipelines.onWindowFocus();
      this.worktreeChanges.onWindowFocus();
    });
    if (windowSub) this.disposables.push(windowSub);

    // Light/high-contrast themes pick different icon variants; resend the kind.
    const colorThemeSub = vscode.window.onDidChangeActiveColorTheme?.(() => {
      this.appearance.postFileIconKind();
      runInBackground(this.appearance.postSyntaxTheme(), 'syntax theme load');
    });
    if (colorThemeSub) this.disposables.push(colorThemeSub);

    const previewSub = hostActions().preview?.onDidChange(() => { this.post(HOST_FEATURES.message()); });
    if (previewSub) this.disposables.push(previewSub);

    this.panel.webview.html = panelHtml(this.panel.webview, extensionUri);

    // The plain settings are posted now, and again on `webviewReady`:
    // messages that arrive before the webview script has attached its
    // listener are dropped, so on first open these could be lost. The ones
    // that read files or git (themes, link rules) wait for `webviewReady`
    // alone, so a panel open doesn't load them twice.
    this.postSettings();

    this.panel.webview.onDidReceiveMessage(
      (message: WebviewMessage) => dispatchMessage(this, message),
      null,
      this.disposables
    );

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    // Discover repos (including submodules) once on init
    runInBackground(this.repos.send(), 'repo discovery');
    this.maybeWriteCommitGraph();
  }

  private onConfigurationChanged(e: vscode.ConfigurationChangeEvent): void {
    for (const setting of changedWebviewSettings(key => e.affectsConfiguration(key))) {
      this.post(setting.message());
    }
    for (const reaction of configReactions(key => e.affectsConfiguration(key))) {
      switch (reaction) {
        case 'autoRefresh': this.repoWatcher.enabled = readAutoRefresh(); this.worktreeChanges.onSettingChanged(); break;
        case 'locale': this.post({ type: 'setLocale', payload: { locale: resolveLocale() } }); break;
        case 'refresh': runInBackground(this.refreshAll(), 'refresh'); break;
        case 'commitLinkRules': runInBackground(this.linkRules.post(), 'commit link rules'); break;
        case 'pipelines': this.pipelines.onSettingChanged(); break;
        case 'pullRequests': this.pullRequests.onSettingChanged(); break;
        case 'worktreeChanges': this.worktreeChanges.onSettingChanged(); break;
        case 'treeSettings': this.appearance.postTreeSettings(); break;
        case 'syntaxTheme': runInBackground(this.appearance.postSyntaxTheme(), 'syntax theme load'); break;
        case 'fileIconTheme': runInBackground(this.appearance.postFileIconTheme(), 'file icon theme load'); break;
        case 'timeout': this.gitService.setDefaultTimeout(readTimeoutMs()); this.worktreeChanges.forgetServices(); break;
        // Applies to the next diff the user opens.
        case 'diffEncoding': this.gitService.setFallbackEncoding(readDiffEncoding(this.repoPath)); this.worktreeChanges.forgetServices(); break;
      }
    }
  }

  public static createOrShow(extensionUri: vscode.Uri, repoPathHint?: string): void {
    const repoPath = repoPathHint ?? defaultRepoPath();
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
        localResourceRoots: baseResourceRoots(extensionUri),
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
      localResourceRoots: baseResourceRoots(extensionUri),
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
    this.pipelines.onGraphShown();
    this.pullRequests.onGraphShown();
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
    // A modal's merge-tree prediction for the old repo: stop the git work too.
    this.predictions.cancelAll();

    this.repoPath = newPath;
    this.gitService = this.createGitService(newPath);

    this.conflicts.reset();
    this.graph.reset();
    this.pipelines.reset();
    this.pullRequests.reset();
    this.remoteTags.reset();
    this.worktreeChanges.reset();
    this.attention.reset();
    this.refsRead = null;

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
    runInBackground(this.linkRules.post(), 'commit link rules');
  }

  public async switchRepo(newPath: string): Promise<void> {
    if (samePath(newPath, this.repoPath)) { return; }
    this.swapRepo(newPath);

    // The discovered list can lag behind the repo VS Code's SCM switched to
    // (e.g. it sits deeper than discovery scans). Add the active repo so the
    // webview can resolve its header/dropdown entry instead of falling back to
    // the first repo while the graph already shows the new one. See issue #96.
    this.repos.postWithActive();

    await this.refreshAll();
    // The webview dropped the old repo's conflict banner with the repo list.
    await this.conflicts.sync();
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
      runInBackground(current.switchRepo(repoPath).then(() => {
        // Another switch may have come in meanwhile: this isn't for that repo.
        return samePath(current.repoPath, repoPath) ? deliver(current) : undefined;
      }), 'repo switch');
      return;
    }
    pend(MainPanel.waiting.for(repoPath));
    MainPanel.panelHost.open(extensionUri, repoPath);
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

  /** What the graph starts with (see SavedGraph). */
  get saved(): SavedGraph { return MainPanel.savedGraph; }

  get pinnedBranches(): readonly string[] { return panelStorage.readPinnedBranches(this.repoPath); }

  refreshAll(scope?: RefreshScope, options?: RefreshOptions): Promise<void> {
    return this.refresh.run(scope, options);
  }

  suppressWatcher(): void {
    this.repoWatcher.suppress();
  }

  onRefsRead(data: BranchData): void {
    this.refsRead = data;
    MainPanel.onSidebarRefresh?.(data, this.repoPath);
    // The graph was sent just before its refs.
    this.pipelines.onRefs(data);
    this.pullRequests.onRefs(data);
    this.remoteTags.onRefs(data);
    this.pipelines.onGraphShown();
    this.pullRequests.onGraphShown();
  }

  /** Tell the webview an operation succeeded (closes its modal / progress). */
  postOperationComplete(operation: CompletedOperation): void {
    this.post({ type: 'operationComplete', payload: { operation } });
  }

  /** `refs` were pushed, maybe with tags: follow the pipelines that starts (see PanelPipelines). */
  onPushed(refs: string[]): void {
    runInBackground(this.pipelines.onPushed(refs), 'pipeline status');
    // Not at once: a push has mostly more to come, and then a refresh.
    this.remoteTags.expectChange();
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
    const conflicts = this.requests.conflicts ? this.conflicts.show() : this.conflicts.sync();
    this.requests.conflicts = false;
    runInBackground(conflicts, 'conflict check');
  }

  /** The settings the webview mirrors that are read from VS Code's config alone. */
  private postSettings(): void {
    // The html already carries the locale for the first paint; this also delivers homeDir.
    const locale = resolveLocale();
    this.post({ type: 'setLocale', payload: { locale, homeDir: homeDir() } });
    for (const setting of WEBVIEW_SETTINGS) this.post(setting.message());
    this.post({ type: 'setUiPrefs', payload: panelStorage.readUiPrefs() });
    this.appearance.postTreeSettings();
  }

  /** Every setting the webview mirrors, the loaded themes and link rules
   *  included; sent when the webview reports ready. */
  postInitialSettings(): void {
    this.appearance.onWebviewReady();
    this.postSettings();
    runInBackground(this.appearance.postFileIconTheme(), 'file icon theme load');
    runInBackground(this.appearance.postSyntaxTheme(), 'syntax theme load');
    runInBackground(this.linkRules.post(), 'commit link rules');
  }

  /** A Gravatar (or the cached miss) for `email`, as a data URI. */
  fetchOnlineAvatar(email: string): Promise<string | null> {
    return panelStorage.avatars.get(email);
  }

  /** Merge changed diff/file-list view preferences into the saved ones. */
  saveUiPrefs(change: Partial<SavedUiPrefs>): void {
    runInBackground(panelStorage.saveUiPrefs(change), 'saving UI preferences');
  }

  /** Show the conflict UI for an operation run outside the panel (a sidebar
   *  stash apply): the file watcher can't see a stash conflict, which leaves
   *  no operation state behind. Opens the panel if needed. */
  public static showConflictsWithPanel(extensionUri: vscode.Uri, repoPath: string): void {
    MainPanel.deliverToPanel(extensionUri, repoPath, panel => panel.conflicts.show(), requests => {
      requests.conflicts = true;
    });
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

  private async onRepoChanged(what: RepoChange): Promise<void> {
    this.lfsCache.onRepoChanged(what);
    if (this.attention.defer(what)) {
      if (refreshScopeFor(what) === 'full') MainPanel.onRefsUnread?.(this.repoPath);
      return;
    }
    await this.showRepoChange(what);
  }

  private async showRepoChange(what: RepoChange): Promise<void> {
    this.post({
      type: 'repoChanged',
      payload: { what },
    });

    // One that fails leaves nothing to go by.
    this.refsRead = null;
    await this.refreshAll(refreshScopeFor(what), { fromWatcher: true });
    // Commit-link rules derive from the remote URL, which a working-tree edit
    // can't change; only re-derive when the config file did (a ref change
    // such as a commit or fetch leaves it alone, and re-reading it costs a git call).
    if (what !== 'status' && await this.linkRules.outdated()) {
      runInBackground(this.linkRules.post(this.refsRead ?? undefined), 'commit link rules');
    }

    await this.conflicts.sync();
  }

  private dispose(): void {
    this.disposed = true;
    if (MainPanel.currentPanel === this) this.leaveCurrent();
    this.predictions.cancelAll();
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
    MainPanel.savedGraph = this.graph.save();
    MainPanel.currentPanel = undefined;
  }
}
