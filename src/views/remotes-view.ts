import * as vscode from 'vscode';
import type { GitService } from '../git/git-service';
import { CachedTreeProvider } from './cached-tree-provider';
import { logWarning } from '../utils/log';
import type { RemoteInfo, BranchInfo, BranchData } from '../git/types';
import { splitUpstreamRef } from '../git/upstream-ref';
import { t } from '../utils/l10n';

type RemoteTreeItem = RemoteItem | RemoteFolderItem | RemoteBranchItem;

export class RemotesViewProvider extends CachedTreeProvider<RemoteInfo[], RemoteTreeItem> {
  private branchCache: Map<string, RemoteTreeItem[]> = new Map();

  constructor(gitService: GitService) { super(gitService, 'remotes'); }

  protected read(): Promise<RemoteInfo[]> { return this.gitService.remotes(); }
  protected pick(data: BranchData): RemoteInfo[] { return data.remotes; }
  protected apply(remotes: RemoteInfo[]): void { this.roots = remotes.map(r => new RemoteItem(r)); }
  protected clearDetails(): void { this.branchCache.clear(); }

  async getChildren(element?: RemoteTreeItem): Promise<RemoteTreeItem[]> {
    if (!element) return this.rootItems();

    if (element instanceof RemoteItem) {
      const remoteName = element.remote.name;
      const cached = this.branchCache.get(remoteName);
      if (cached) return cached;

      const git = this.gitService;
      try {
        const branches = await git.branches();
        // A repo switch while reading: these are the old repo's branches.
        if (git !== this.gitService) return [];
        // b.remote is resolved against the configured remotes, so `a/b/x` on
        // remote `a/b` is not also listed under a remote named `a`. The
        // symbolic `<remote>/HEAD` shows up named just `<remote>`; skip it.
        const remoteBranches = branches.filter(b => b.remote === remoteName && b.name !== remoteName);
        const items = buildRemoteBranchTree(remoteBranches);
        this.branchCache.set(remoteName, items);
        return items;
      } catch (err) {
        logWarning('remotes view: reading branches failed', err);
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
