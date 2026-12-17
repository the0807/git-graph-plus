import * as vscode from 'vscode';
import type { GitService } from '../git/git-service';
import { CachedTreeProvider } from './cached-tree-provider';
import { homeDir as getHomeDir } from '../utils/home';
import { pathBelow, tildePath } from '../utils/path';
import type { WorktreeInfo, BranchData } from '../git/types';
import { t } from '../utils/l10n';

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
    // `(detached)` is a git state, left untranslated like the toolbar's.
    const branch = worktree.branch || '(detached)';
    const label = worktree.isMain ? t('worktreeMainLabel', branch) : branch;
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
      title: t('worktreeOpen'),
      arguments: [this],
    };
    this.tooltip = [
      t('worktreePath', worktree.path),
      t('worktreeBranch', branch),
      worktree.locked ? t('worktreeLocked') : '',
      worktree.prunable ? t('worktreePrunable') : '',
    ].filter(Boolean).join('\n');
  }
}
