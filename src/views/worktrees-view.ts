import * as vscode from 'vscode';
import type { GitService } from '../git/git-service';
import { CachedTreeProvider } from './cached-tree-provider';
import { homeDir as getHomeDir } from '../utils/home';
import { pathBelow, tildePath } from '../utils/path';
import type { WorktreeInfo, BranchData } from '../git/types';

export class WorktreesViewProvider extends CachedTreeProvider<WorktreeInfo[], WorktreeItem> {
  constructor(gitService: GitService) { super(gitService, 'worktrees'); }

  protected read(): Promise<WorktreeInfo[]> { return this.gitService.worktreeList(); }
  protected pick(data: BranchData): WorktreeInfo[] { return data.worktrees; }
  protected apply(worktrees: WorktreeInfo[]): void {
    this.roots = worktrees.map(w => new WorktreeItem(w, this.gitService.rootPath));
  }

  async getChildren(element?: WorktreeItem): Promise<WorktreeItem[]> {
    return element ? [] : this.rootItems();
  }
}

class WorktreeItem extends vscode.TreeItem {
  constructor(public readonly worktree: WorktreeInfo, repoPath: string) {
    const label = worktree.isMain
      ? `${worktree.branch} (main)`
      : worktree.branch || '(detached)';
    super(label, vscode.TreeItemCollapsibleState.None);

    this.contextValue = worktree.isMain ? 'worktree-main' : 'worktree';
    this.iconPath = new vscode.ThemeIcon(
      worktree.locked ? 'lock' : worktree.isMain ? 'home' : 'worktree'
    );
    // git writes forward slashes on Windows too, so compare with pathBelow.
    const inRepo = pathBelow(worktree.path, repoPath);
    const displayPath = inRepo ? '.' + inRepo : tildePath(worktree.path, getHomeDir());
    this.description = worktree.isMain ? '' : displayPath;
    this.command = {
      command: 'gitGraphPlus.openWorktree',
      title: 'Open Worktree',
      arguments: [this],
    };
    this.tooltip = [
      `Path: ${worktree.path}`,
      `Branch: ${worktree.branch || '(detached)'}`,
      worktree.locked ? 'Locked' : '',
      worktree.prunable ? 'Prunable' : '',
    ].filter(Boolean).join('\n');
  }
}
