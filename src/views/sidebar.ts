import * as vscode from 'vscode';
import * as path from 'path';
import type { GitService } from '../git/git-service';
import { BranchesViewProvider } from './branches-view';
import { RemotesViewProvider } from './remotes-view';
import { TagsViewProvider } from './tags-view';
import { StashesViewProvider } from './stashes-view';
import { WorktreesViewProvider } from './worktrees-view';
import { runInBackground } from '../utils/background';
import { samePath } from '../utils/path';
import type { BranchData } from '../git/types';

interface SidebarProvider extends vscode.Disposable {
  setGitService(gitService: GitService): void;
  prefetch(): Promise<void>;
  refresh(): Promise<void>;
  /** Show the graph panel's freshly read refs, without asking git again. */
  show(data: BranchData): void;
}

interface SidebarView {
  view: vscode.TreeView<unknown>;
  provider: SidebarProvider;
  /** Changed while hidden: refresh once it is shown. */
  stale: boolean;
  painted: boolean;
}

/** How long sidebar refresh requests are coalesced before one runs. */
const REFRESH_DEBOUNCE_MS = 300;

/**
 * The five sidebar tree views (branches, remotes, tags, stashes, worktrees)
 * for the active repo, and their refresh: debounced, one at a time, and only
 * for the views the user can see.
 */
export class Sidebar implements vscode.Disposable {
  readonly branches: BranchesViewProvider;
  private readonly branchesView: vscode.TreeView<unknown>;
  private readonly views: SidebarView[];
  private readonly disposables: vscode.Disposable[] = [];
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private revealTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshing = false;
  private refreshQueued = false;
  private repoPath: string;
  private gitService: GitService;

  constructor(gitService: GitService, repoPath: string) {
    this.repoPath = repoPath;
    this.gitService = gitService;
    this.branches = new BranchesViewProvider(gitService);
    const entries: Array<[string, SidebarProvider]> = [
      ['gitGraphPlus.branches', this.branches],
      ['gitGraphPlus.remotes', new RemotesViewProvider(gitService)],
      ['gitGraphPlus.tags', new TagsViewProvider(gitService)],
      ['gitGraphPlus.stashes', new StashesViewProvider(gitService)],
      ['gitGraphPlus.worktrees', new WorktreesViewProvider(gitService)],
    ];
    this.views = entries.map(([id, provider]) => ({
      view: vscode.window.createTreeView(id, { treeDataProvider: provider as unknown as vscode.TreeDataProvider<unknown> }),
      provider,
      stale: false,
      painted: false,
    }));
    this.branchesView = this.views[0].view;
    for (const entry of this.views) {
      this.disposables.push(entry.provider, entry.view, entry.view.onDidChangeVisibility(e => this.onVisibility(entry, e.visible)));
    }
    this.setDescription(repoPath);
  }

  /** Point every view at another repo, and refresh them once (visible views
   *  now, hidden ones when shown). */
  setRepo(gitService: GitService, repoPath: string): void {
    this.repoPath = repoPath;
    this.gitService = gitService;
    for (const { provider } of this.views) provider.setGitService(gitService);
    this.setDescription(repoPath);
    this.scheduleRefresh();
  }

  /** Load every view's data up front, so the first expand is instant. */
  prefetch(): Promise<void> {
    return Promise.all(this.views.map(v => v.provider.prefetch())).then(() => undefined);
  }

  /** Refresh soon; requests within the debounce window run once. */
  scheduleRefresh = (): void => {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      runInBackground(this.refresh(), 'sidebar refresh');
    }, REFRESH_DEBOUNCE_MS);
  };

  /** Refresh now. A request during a refresh runs once more after it. */
  async refresh(): Promise<void> {
    if (this.refreshing) { this.refreshQueued = true; return; }
    this.refreshing = true;
    // A read already running may predate the change this refresh is for.
    this.gitService.invalidateReads();
    try {
      // Only views the user can see are refreshed now; a hidden or collapsed
      // view is marked stale and refreshed when it becomes visible. Most of
      // the time the graph panel is in use and the sidebar isn't, so this
      // skips five git spawns per ref change that nobody would look at.
      await Promise.all(this.views.map(v => {
        if (v.view.visible) { v.stale = false; return v.provider.refresh(); }
        v.stale = true;
        return undefined;
      }));

      this.revealCurrentBranch();
    } finally {
      this.refreshing = false;
      if (this.refreshQueued) {
        this.refreshQueued = false;
        runInBackground(this.refresh(), 'sidebar refresh');
      }
    }
  }

  /**
   * The graph panel finished a full refresh: show the refs it read instead of
   * asking git for the same five lists again. Data from another repo (the
   * panel mid-switch) falls back to a normal refresh.
   */
  showPanelData = (data: BranchData, repoPath: string): void => {
    if (!samePath(repoPath, this.repoPath)) { this.scheduleRefresh(); return; }
    // The sidebar's own watcher saw the same ref change and has a refresh
    // queued; these refs were read after that change, so it would only run
    // the same git calls again. A later change re-arms it (and the panel's
    // watcher refreshes again too).
    if (this.refreshTimer) { clearTimeout(this.refreshTimer); this.refreshTimer = null; }
    for (const entry of this.views) {
      entry.provider.show(data);
      entry.stale = false;
    }
    this.revealCurrentBranch();
  };

  /** Reveal the current branch (expanding its folders), but only if the view
   *  is already visible, so the sidebar doesn't jump to it. */
  private revealCurrentBranch(): void {
    const currentItem = this.branches.getCurrentItem();
    if (currentItem && this.branchesView.visible) {
      // Small delay so the tree view has processed the data change.
      if (this.revealTimer) clearTimeout(this.revealTimer);
      this.revealTimer = setTimeout(() => {
        this.revealTimer = null;
        this.branchesView.reveal(currentItem, { select: false, focus: false, expand: true }).then(undefined, () => {
          // Expected when the tree changed again before the reveal ran (the
          // item is gone); the next refresh reveals the branch anew.
        });
      }, 100);
    }
  }

  dispose(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
    if (this.revealTimer) clearTimeout(this.revealTimer);
    this.revealTimer = null;
    for (const d of this.disposables) d.dispose();
  }

  private setDescription(repoPath: string): void {
    const name = path.basename(repoPath);
    for (const { view } of this.views) view.description = name;
  }

  private onVisibility(entry: SidebarView, visible: boolean): void {
    if (!visible) return;
    // A view first shown by expanding its collapsed section gets its items at
    // once, but VS Code lays its list out at zero height and paints the rows
    // only ~2 s later, when it updates the view's message. Setting the message
    // (to the same value) runs that update now.
    if (!entry.painted) {
      entry.painted = true;
      const { message } = entry.view;
      entry.view.message = message;
    }
    if (entry.stale) {
      entry.stale = false;
      runInBackground(entry.provider.refresh(), 'sidebar refresh');
    }
  }
}
