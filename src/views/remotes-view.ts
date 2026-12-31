import * as vscode from 'vscode';
import { isRemoteBranch, remoteBranchParts } from '../git/branch-kind';
import { buildFolderTree } from './folder-tree';
import type { GitService } from '../git/git-service';
import { CachedTreeProvider } from './cached-tree-provider';
import { withForgeTerms } from '../utils/remote-forge';
import { logWarning } from '../utils/log';
import type { RemoteInfo, BranchInfo, RemoteBranch, BranchData } from '../git/types';
import { safeRemoteUrl, shortRemoteUrl } from '../git/remote-address';
import { t } from '../utils/l10n';

type RemoteTreeItem = RemoteItem | RemoteFolderItem | RemoteBranchItem;

export class RemotesViewProvider extends CachedTreeProvider<RemoteInfo[], RemoteTreeItem> {
  private branchCache: Map<string, RemoteTreeItem[]> = new Map();

  constructor(gitService: GitService) { super(gitService, 'remotes'); }

  protected async read(): Promise<RemoteInfo[]> { return withForgeTerms(await this.gitService.remotes()); }
  protected pick(data: BranchData): RemoteInfo[] { return data.remotes; }
  protected apply(remotes: RemoteInfo[]): void { this.roots = remotes.map(r => new RemoteItem(r)); }
  protected override clearDetails(): void { this.branchCache.clear(); }

  /** Also fill each remote's branches from what the panel read, so an
   *  expanded remote doesn't run `git branches` again on every refresh. */
  override show(data: BranchData): void {
    super.show(data);
    for (const remote of data.remotes) {
      this.branchCache.set(remote.name, remoteBranchItems(data.branches, remote));
    }
  }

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
        const items = remoteBranchItems(branches, element.remote);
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

/** The tree of `remote`'s branches. b.remote is resolved against the
 *  configured remotes, so `a/b/x` on remote `a/b` is not also listed under a
 *  remote named `a`. */
function remoteBranchItems(branches: BranchInfo[], remote: RemoteInfo): RemoteTreeItem[] {
  return buildRemoteBranchTree(branches.filter(isRemoteBranch).filter(b => b.remote === remote.name), remote.mergeRequests === true);
}

/** A remote's branches as a folder tree, like the Branches view:
 *  `origin/feature/a` sits in a `feature` folder under `origin`. */
function buildRemoteBranchTree(branches: RemoteBranch[], mergeRequests: boolean): RemoteTreeItem[] {
  return buildFolderTree<RemoteBranch, RemoteBranchItem, RemoteFolderItem>(
    branches,
    shortName,
    (branch, name) => new RemoteBranchItem(branch, mergeRequests, name),
    name => new RemoteFolderItem(name),
    b => !!b.isDefault,
  );
}

class RemoteItem extends vscode.TreeItem {
  constructor(public readonly remote: RemoteInfo) {
    super(remote.name, vscode.TreeItemCollapsibleState.Collapsed);
    this.contextValue = 'remote';
    this.iconPath = new vscode.ThemeIcon('cloud');
    const fetchUrl = safeRemoteUrl(remote.fetchUrl);
    this.description = shortRemoteUrl(fetchUrl);
    this.tooltip = `Fetch: ${fetchUrl}\nPush: ${safeRemoteUrl(remote.pushUrl)}`;
  }
}

/** The branch name without its `<remote>/` prefix. */
function shortName(branch: RemoteBranch): string {
  return remoteBranchParts(branch).branch;
}

class RemoteFolderItem extends vscode.TreeItem {
  public children: Array<RemoteBranchItem | RemoteFolderItem> = [];
  constructor(public readonly folderName: string) {
    super(folderName, vscode.TreeItemCollapsibleState.Collapsed);
    this.contextValue = 'remote-branch-folder';
    this.iconPath = new vscode.ThemeIcon('folder');
  }
}

class RemoteBranchItem extends vscode.TreeItem {
  constructor(public readonly branch: RemoteBranch, mergeRequests: boolean, displayName: string = shortName(branch)) {
    super(displayName, vscode.TreeItemCollapsibleState.None);
    // Which of the two names its menu gives a pull request.
    this.contextValue = mergeRequests ? 'remote-branch-mr' : 'remote-branch';
    this.iconPath = new vscode.ThemeIcon('git-branch');
    this.tooltip = branch.name;

    this.command = {
      command: 'gitGraphPlus.showRefInGraph',
      title: t('showInGraph'),
      arguments: [{ hash: this.branch.hash }],
    };
  }
}
