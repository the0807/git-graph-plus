import * as vscode from 'vscode';
import type { GitService } from '../git/git-service';
import { CachedTreeProvider } from './cached-tree-provider';
import { runInBackground } from '../utils/background';
import type { BranchData, BranchInfo, WorktreeInfo } from '../git/types';
import { logWarning } from '../utils/log';
import { t } from '../utils/l10n';

type BranchTreeItem = BranchFolderItem | BranchLeafItem;

/** The local branches, and the worktrees that tell which are checked out elsewhere. */
interface BranchesViewData { branches: BranchInfo[]; worktrees: WorktreeInfo[] }

export class BranchesViewProvider extends CachedTreeProvider<BranchesViewData, BranchTreeItem> {
  private currentItem: BranchLeafItem | null = null;

  constructor(gitService: GitService) { super(gitService, 'branches'); }

  public getCurrentItem(): BranchLeafItem | null {
    return this.currentItem;
  }

  protected async read(): Promise<BranchesViewData> {
    const [branches, worktrees] = await Promise.all([
      this.gitService.branches(),
      // Only marks branches checked out elsewhere: the branches still show without it.
      this.gitService.worktreeList().catch((err: unknown) => {
        logWarning('reading the worktree list for the branches view failed', err);
        return [];
      }),
    ]);
    return { branches, worktrees };
  }
  protected pick(data: BranchData): BranchesViewData { return { branches: data.branches, worktrees: data.worktrees }; }

  protected apply({ branches, worktrees }: BranchesViewData): void {
    const { items, currentItem } = buildBranchTree(branches.filter(b => !b.remote), worktrees);
    this.roots = items;
    this.currentItem = currentItem;
    const current = branches.find(b => b.current && !b.remote);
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

/**
 * Builds a hierarchical folder tree from flat branch names.
 */
function buildBranchTree(branches: BranchInfo[], worktrees: readonly WorktreeInfo[]): { items: BranchTreeItem[]; currentItem: BranchLeafItem | null } {
  // A branch checked out in a linked worktree (as the graph's branch menu
  // tells them apart): its menu removes that worktree instead of adding one.
  const linkedWorktrees = new Map(worktrees.filter(w => !w.isMain && w.branch).map(w => [w.branch, w]));
  interface FolderNode {
    branches: BranchInfo[];
    subfolders: Map<string, FolderNode>;
  }

  const root: FolderNode = { branches: [], subfolders: new Map() };

  for (const branch of branches) {
    const parts = branch.name.split('/');
    if (parts.length === 1) {
      root.branches.push(branch);
    } else {
      let node = root;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!node.subfolders.has(parts[i])) {
          node.subfolders.set(parts[i], { branches: [], subfolders: new Map() });
        }
        node = node.subfolders.get(parts[i])!;
      }
      node.branches.push(branch);
    }
  }

  let currentItem: BranchLeafItem | null = null;

  function render(node: FolderNode, parent?: BranchFolderItem): BranchTreeItem[] {
    const sortedBranches = [...node.branches].sort((a, b) => {
      const nameA = a.name.includes('/') ? a.name.split('/').pop()! : a.name;
      const nameB = b.name.includes('/') ? b.name.split('/').pop()! : b.name;
      const [orderA, lowerA] = branchSortKey(nameA);
      const [orderB, lowerB] = branchSortKey(nameB);
      if (orderA !== orderB) { return orderA - orderB; }
      return lowerA.localeCompare(lowerB);
    });

    const sortedFolders = [...node.subfolders.entries()].sort((a, b) =>
      a[0].toLowerCase().localeCompare(b[0].toLowerCase())
    );

    const items: BranchTreeItem[] = [];

    for (const branch of sortedBranches) {
      const displayName = branch.name.includes('/') ? branch.name.split('/').pop()! : branch.name;
      const item = new BranchLeafItem(branch, displayName, parent, linkedWorktrees.get(branch.name));
      if (branch.current) { currentItem = item; }
      items.push(item);
    }

    for (const [name, sub] of sortedFolders) {
      const folderItem = new BranchFolderItem(name, parent);
      folderItem.children = render(sub, folderItem);
      items.push(folderItem);
    }

    return items;
  }

  const items = render(root);
  return { items, currentItem };
}

const PRIMARY_BRANCHES = ['main', 'master', 'develop', 'dev', 'trunk'];

function branchSortKey(name: string): [number, string] {
  const lower = name.toLowerCase();
  if (PRIMARY_BRANCHES.includes(lower)) { return [0, lower]; }
  return [1, lower];
}

class BranchFolderItem extends vscode.TreeItem {
  public children: BranchTreeItem[] = [];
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
    public readonly branch: BranchInfo,
    displayName: string,
    public readonly parent?: BranchFolderItem,
    /** The linked worktree it is checked out in; read by Remove Worktree. */
    public readonly worktree?: WorktreeInfo,
  ) {
    super(displayName, vscode.TreeItemCollapsibleState.None);

    this.contextValue = branch.current ? 'branch-current' : worktree ? 'branch-worktree' : 'branch';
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
