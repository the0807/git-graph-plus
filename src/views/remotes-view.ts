import * as vscode from 'vscode';
import { GitService } from '../git/git-service';
import type { RemoteInfo, BranchInfo } from '../git/types';
import { splitUpstreamRef } from '../git/git-parser';
import { t } from '../utils/l10n';

type RemoteTreeItem = RemoteItem | RemoteBranchItem;

export class RemotesViewProvider implements vscode.TreeDataProvider<RemoteTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<RemoteTreeItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private rootCache: RemoteTreeItem[] | null = null;
  private branchCache: Map<string, RemoteTreeItem[]> = new Map();
  private pending: Promise<void> | null = null;

  constructor(private gitService: GitService) {}

  public setGitService(gitService: GitService): void {
    this.gitService = gitService;
    this.rootCache = null;
    this.branchCache.clear();
    this.refresh();
  }

  private fetchId = 0;

  refresh(): Promise<void> {
    this.branchCache.clear();
    this.pending = this.doFetch();
    return this.pending;
  }

  prefetch(): Promise<void> {
    if (!this.pending) this.pending = this.doFetch();
    return this.pending;
  }

  private async doFetch(): Promise<void> {
    const id = ++this.fetchId;
    try { this.rootCache = (await this.gitService.remotes()).map(r => new RemoteItem(r)); }
    catch { /* keep old cache */ }
    if (id === this.fetchId) { this.pending = null; this._onDidChangeTreeData.fire(); }
  }

  dispose(): void { this._onDidChangeTreeData.dispose(); }

  getTreeItem(element: RemoteTreeItem): vscode.TreeItem {
    return element;
  }

  async getChildren(element?: RemoteTreeItem): Promise<RemoteTreeItem[]> {
    if (!element) {
      if (this.rootCache) return this.rootCache;
      try { this.rootCache = (await this.gitService.remotes()).map(r => new RemoteItem(r)); }
      catch { /* ignore */ }
      return this.rootCache ?? [];
    }

    if (element instanceof RemoteItem) {
      const remoteName = element.remote.name;
      const cached = this.branchCache.get(remoteName);
      if (cached) return cached;

      try {
        const branches = await this.gitService.branches();
        // b.remote is resolved against the configured remotes, so `a/b/x` on
        // remote `a/b` is not also listed under a remote named `a`. The
        // symbolic `<remote>/HEAD` shows up named just `<remote>`; skip it.
        const remoteBranches = branches.filter(b => b.remote === remoteName && b.name !== remoteName);
        const PRIMARY = ['main', 'master'];
        remoteBranches.sort((a, b) => {
          const nameA = shortName(a);
          const nameB = shortName(b);
          const lowerA = nameA.toLowerCase();
          const lowerB = nameB.toLowerCase();
          const orderA = PRIMARY.includes(lowerA) ? 0 : 1;
          const orderB = PRIMARY.includes(lowerB) ? 0 : 1;
          if (orderA !== orderB) { return orderA - orderB; }
          return lowerA.localeCompare(lowerB);
        });
        const items = remoteBranches.map(b => new RemoteBranchItem(b));
        this.branchCache.set(remoteName, items);
        return items;
      } catch {
        return [];
      }
    }

    return [];
  }
}

class RemoteItem extends vscode.TreeItem {
  constructor(public readonly remote: RemoteInfo) {
    super(remote.name, vscode.TreeItemCollapsibleState.Collapsed);
    this.contextValue = 'remote';
    this.iconPath = new vscode.ThemeIcon('cloud');
    this.tooltip = `Fetch: ${remote.fetchUrl}\nPush: ${remote.pushUrl}`;
  }
}

/** The branch name without its `<remote>/` prefix. */
function shortName(branch: BranchInfo): string {
  return splitUpstreamRef(branch.name, branch.remote ? [branch.remote] : []).branch;
}

class RemoteBranchItem extends vscode.TreeItem {
  constructor(public readonly branch: BranchInfo) {
    const displayName = shortName(branch);
    super(displayName, vscode.TreeItemCollapsibleState.None);
    this.contextValue = 'remote-branch';
    this.iconPath = new vscode.ThemeIcon('git-branch');
    this.tooltip = branch.name;

    this.command = {
      command: 'gitGraphPlus.showRefInGraph',
      title: t('showInGraph'),
      arguments: [{ hash: this.branch.hash }],
    };
  }
}
