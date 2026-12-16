import * as vscode from 'vscode';
import { GitService } from '../git/git-service';
import type { RemoteInfo, BranchInfo, BranchData } from '../git/types';
import { splitUpstreamRef } from '../git/upstream-ref';
import { t } from '../utils/l10n';
import { runInBackground } from '../utils/background';

type RemoteTreeItem = RemoteItem | RemoteFolderItem | RemoteBranchItem;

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
    runInBackground(this.refresh(), 'sidebar refresh');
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

  /** Show what the graph panel just read, without asking git again. */
  show(data: BranchData): void {
    ++this.fetchId; // a fetch still running is older
    this.rootCache = data.remotes.map(r => new RemoteItem(r));
    this.pending = null;
    this._onDidChangeTreeData.fire();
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
        const items = buildRemoteBranchTree(remoteBranches);
        this.branchCache.set(remoteName, items);
        return items;
      } catch {
        return [];
      }
    }

    if (element instanceof RemoteFolderItem) return element.children;

    return [];
  }
}

const PRIMARY = ['main', 'master'];

/**
 * Groups a remote's branches into folders by `/`, like the Branches view:
 * `origin/feature/a` sits in a `feature` folder under `origin`. Branches come
 * first (main/master on top), then folders, each sorted case-insensitively.
 */
function buildRemoteBranchTree(branches: BranchInfo[]): RemoteTreeItem[] {
  interface FolderNode { branches: BranchInfo[]; subfolders: Map<string, FolderNode> }
  const root: FolderNode = { branches: [], subfolders: new Map() };
  for (const branch of branches) {
    const parts = shortName(branch).split('/');
    let node = root;
    for (const part of parts.slice(0, -1)) {
      if (!node.subfolders.has(part)) node.subfolders.set(part, { branches: [], subfolders: new Map() });
      node = node.subfolders.get(part)!;
    }
    node.branches.push(branch);
  }

  const render = (node: FolderNode): RemoteTreeItem[] => {
    const leaves = node.branches.map(b => ({ b, name: shortName(b).split('/').pop()! }));
    leaves.sort((a, b) => {
      const lowerA = a.name.toLowerCase();
      const lowerB = b.name.toLowerCase();
      const orderA = PRIMARY.includes(lowerA) ? 0 : 1;
      const orderB = PRIMARY.includes(lowerB) ? 0 : 1;
      if (orderA !== orderB) { return orderA - orderB; }
      return lowerA.localeCompare(lowerB);
    });
    const folders = [...node.subfolders.entries()].sort((a, b) => a[0].toLowerCase().localeCompare(b[0].toLowerCase()));
    return [
      ...leaves.map(({ b, name }) => new RemoteBranchItem(b, name)),
      ...folders.map(([name, sub]) => {
        const folder = new RemoteFolderItem(name);
        folder.children = render(sub);
        return folder;
      }),
    ];
  };
  return render(root);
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

class RemoteFolderItem extends vscode.TreeItem {
  public children: RemoteTreeItem[] = [];
  constructor(public readonly folderName: string) {
    super(folderName, vscode.TreeItemCollapsibleState.Collapsed);
    this.contextValue = 'remote-branch-folder';
    this.iconPath = new vscode.ThemeIcon('folder');
  }
}

class RemoteBranchItem extends vscode.TreeItem {
  constructor(public readonly branch: BranchInfo, displayName: string = shortName(branch)) {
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
