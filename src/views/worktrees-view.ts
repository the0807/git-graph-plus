import * as vscode from 'vscode';
import { GitService } from '../git/git-service';
import { homeDir as getHomeDir } from '../utils/home';
import type { WorktreeInfo, BranchData } from '../git/types';
import { runInBackground } from '../utils/background';

export class WorktreesViewProvider implements vscode.TreeDataProvider<WorktreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<WorktreeItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private gitService: GitService) {}

  public setGitService(gitService: GitService): void {
    this.gitService = gitService;
    this.cache = null;
    runInBackground(this.refresh(), 'sidebar refresh');
  }

  private cache: WorktreeItem[] | null = null;
  private pending: Promise<void> | null = null;

  private fetchId = 0;

  refresh(): Promise<void> { this.pending = this.doFetch(); return this.pending; }

  prefetch(): Promise<void> {
    if (!this.pending) this.pending = this.doFetch();
    return this.pending;
  }

  private async doFetch(): Promise<void> {
    const id = ++this.fetchId;
    try { this.cache = (await this.gitService.worktreeList()).map(w => new WorktreeItem(w, this.gitService.rootPath)); }
    catch { /* keep old cache */ }
    if (id === this.fetchId) { this.pending = null; this._onDidChangeTreeData.fire(); }
  }

  /** Show what the graph panel just read, without asking git again. */
  show(data: BranchData): void {
    ++this.fetchId; // a fetch still running is older
    this.cache = data.worktrees.map(w => new WorktreeItem(w, this.gitService.rootPath));
    this.pending = null;
    this._onDidChangeTreeData.fire();
  }

  dispose(): void { this._onDidChangeTreeData.dispose(); }

  getTreeItem(element: WorktreeItem): vscode.TreeItem { return element; }

  async getChildren(element?: WorktreeItem): Promise<WorktreeItem[]> {
    if (element) return [];
    if (this.cache) return this.cache;
    try { this.cache = (await this.gitService.worktreeList()).map(w => new WorktreeItem(w, this.gitService.rootPath)); }
    catch { /* ignore */ }
    return this.cache ?? [];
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
    const homeDir = getHomeDir();
    const repoPathWithSlash = repoPath.endsWith('/') ? repoPath : repoPath + '/';
    let displayPath: string;
    if (worktree.path.startsWith(repoPathWithSlash)) {
      displayPath = './' + worktree.path.substring(repoPathWithSlash.length);
    } else if (homeDir) {
      displayPath = worktree.path.replace(homeDir, '~');
    } else {
      displayPath = worktree.path;
    }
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
