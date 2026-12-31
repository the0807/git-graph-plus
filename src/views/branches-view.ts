import * as vscode from 'vscode';
import { findCurrentBranch, isLocalBranch } from '../git/branch-kind';
import { buildFolderTree } from './folder-tree';
import type { GitService } from '../git/git-service';
import { otherWorktreeOf } from '../git/worktree-use';
import { CachedTreeProvider } from './cached-tree-provider';
import { runInBackground } from '../utils/background';
import type { BranchData, BranchInfo, LocalBranch, RemoteInfo, WorktreeInfo } from '../git/types';
import { logWarning } from '../utils/log';
import { getsMergeRequest, withForgeTerms } from '../utils/remote-forge';
import { t } from '../utils/l10n';

type BranchTreeItem = BranchFolderItem | BranchLeafItem;

/** The local branches, the worktrees that tell which are checked out elsewhere,
 *  and the remotes, whose host names what a branch's menu creates. */
interface BranchesViewData { branches: BranchInfo[]; worktrees: WorktreeInfo[]; remotes: RemoteInfo[] }

export class BranchesViewProvider extends CachedTreeProvider<BranchesViewData, BranchTreeItem> {
  private currentItem: BranchLeafItem | null = null;

  constructor(gitService: GitService) { super(gitService, 'branches'); }

  public getCurrentItem(): BranchLeafItem | null {
    return this.currentItem;
  }

  protected async read(): Promise<BranchesViewData> {
    const [branches, worktrees, remotes] = await Promise.all([
      this.gitService.branches(),
      // Only marks branches checked out elsewhere: the branches still show without it.
      this.gitService.worktreeList().catch((err: unknown) => {
        logWarning('reading the worktree list for the branches view failed', err);
        return [];
      }),
      this.gitService.remotes().catch((err: unknown) => {
        logWarning('reading the remotes for the branches view failed', err);
        return [];
      }),
    ]);
    return { branches, worktrees, remotes: withForgeTerms(remotes) };
  }
  protected pick(data: BranchData): BranchesViewData { return { branches: data.branches, worktrees: data.worktrees, remotes: data.remotes }; }

  protected apply({ branches, worktrees, remotes }: BranchesViewData): void {
    const { items, currentItem } = buildBranchTree(branches.filter(isLocalBranch), worktrees, remotes);
    this.roots = items;
    this.currentItem = currentItem;
    const current = findCurrentBranch(branches);
    // A "gone" upstream (remote branch deleted) counts as no upstream so the
    // sidebar shows Publish instead of Push, matching the toolbar button.
    runInBackground(
      Promise.resolve(vscode.commands.executeCommand('setContext', 'gitGraphPlus.currentBranchHasUpstream', current ? (!!current.upstream && !current.upstreamGone) : true)),
      'set currentBranchHasUpstream context',
    );
  }

  getParent(element: BranchTreeItem): BranchTreeItem | undefined {
    return element.parent;
  }

  async getChildren(element?: BranchTreeItem): Promise<BranchTreeItem[]> {
    if (element instanceof BranchFolderItem) return element.children;
    return this.rootItems();
  }
}

/** The local branches as a folder tree, and the item of the current one. */
function buildBranchTree(branches: LocalBranch[], worktrees: readonly WorktreeInfo[], remotes: readonly RemoteInfo[]): { items: BranchTreeItem[]; currentItem: BranchLeafItem | null } {
  // A branch checked out in another worktree (as the graph's branch menu
  // tells them apart): its menu opens that worktree instead of adding one.
  const current = findCurrentBranch(branches)?.name;
  let currentItem: BranchLeafItem | null = null;
  const items = buildFolderTree<LocalBranch, BranchLeafItem, BranchFolderItem>(
    branches,
    b => b.name,
    (branch, name, parent) => {
      const item = new BranchLeafItem(branch, name, getsMergeRequest(branch, remotes), parent, otherWorktreeOf(branch.name, worktrees, current));
      if (branch.current) currentItem = item;
      return item;
    },
    (name, parent) => new BranchFolderItem(name, parent),
    b => !!b.isDefault,
  );
  return { items, currentItem };
}

class BranchFolderItem extends vscode.TreeItem {
  public children: Array<BranchLeafItem | BranchFolderItem> = [];
  constructor(
    public readonly folderName: string,
    public readonly parent?: BranchFolderItem
  ) {
    super(folderName, vscode.TreeItemCollapsibleState.Collapsed);
    this.contextValue = 'branch-folder';
    this.iconPath = new vscode.ThemeIcon('folder');
  }
}

class BranchLeafItem extends vscode.TreeItem {
  constructor(
    public readonly branch: LocalBranch,
    displayName: string,
    mergeRequests: boolean,
    public readonly parent?: BranchFolderItem,
    /** The other worktree it is checked out in; read by Open and Remove Worktree. */
    public readonly worktree?: WorktreeInfo,
  ) {
    super(displayName, vscode.TreeItemCollapsibleState.None);

    // `-mr`: its menu creates a merge request rather than a pull request.
    // `-main-worktree`: neither that worktree nor its branch can be removed.
    const kind = branch.current ? '-current' : !worktree ? '' : worktree.isMain ? '-main-worktree' : '-worktree';
    this.contextValue = 'branch' + kind + (mergeRequests ? '-mr' : '');
    this.iconPath = new vscode.ThemeIcon(branch.current ? 'check' : 'git-branch');

    if (branch.current) {
      this.description = t('branchCurrent');
    }

    const badges: string[] = [];
    if (branch.ahead > 0) { badges.push(`↑${branch.ahead}`); }
    if (branch.behind > 0) { badges.push(`↓${branch.behind}`); }
    if (badges.length > 0) {
      this.description = (this.description ? this.description + ' ' : '') + badges.join(' ');
    }

    this.tooltip = `${branch.name}${branch.upstream ? ` → ${branch.upstream}` : ''}`;

    // A click selects and shows the branch tip in the graph (like stashes);
    // actions stay on the right-click menu instead of a click-time QuickPick.
    this.command = {
      command: 'gitGraphPlus.showRefInGraph',
      title: t('showInGraph'),
      arguments: [{ hash: this.branch.hash }],
    };
  }
}
