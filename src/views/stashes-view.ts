import * as vscode from 'vscode';
import { GitService } from '../git/git-service';
import type { StashEntry, BranchData } from '../git/types';
import { formatRelativeAndAbsolute } from '../utils/relative-date';
import { runInBackground } from '../utils/background';

export class StashesViewProvider implements vscode.TreeDataProvider<StashItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<StashItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private cache: StashItem[] | null = null;
  private pending: Promise<void> | null = null;

  constructor(private gitService: GitService) {}

  public setGitService(gitService: GitService): void {
    this.gitService = gitService;
    this.cache = null;
    runInBackground(this.refresh(), 'sidebar refresh');
  }

  private fetchId = 0;

  refresh(): Promise<void> { this.pending = this.doFetch(); return this.pending; }

  prefetch(): Promise<void> {
    if (!this.pending) this.pending = this.doFetch();
    return this.pending;
  }

  private async doFetch(): Promise<void> {
    const id = ++this.fetchId;
    try { this.cache = (await this.gitService.stashList()).map(s => new StashItem(s)); }
    catch { /* keep old cache */ }
    if (id === this.fetchId) { this.pending = null; this._onDidChangeTreeData.fire(); }
  }

  /** Show what the graph panel just read, without asking git again. */
  show(data: BranchData): void {
    ++this.fetchId; // a fetch still running is older
    this.cache = data.stashes.map(s => new StashItem(s));
    this.pending = null;
    this._onDidChangeTreeData.fire();
  }

  dispose(): void { this._onDidChangeTreeData.dispose(); }

  getTreeItem(element: StashItem): vscode.TreeItem { return element; }

  async getChildren(element?: StashItem): Promise<StashItem[]> {
    if (element) return [];
    if (this.cache) return this.cache;
    try { this.cache = (await this.gitService.stashList()).map(s => new StashItem(s)); }
    catch { /* ignore */ }
    return this.cache ?? [];
  }
}

class StashItem extends vscode.TreeItem {
  constructor(public readonly stash: StashEntry) {
    super(`stash@{${stash.index}}`, vscode.TreeItemCollapsibleState.None);
    this.contextValue = 'stash';
    this.iconPath = new vscode.ThemeIcon('archive');
    this.description = stash.message || '';
    // Readable date instead of the raw ISO string.
    const date = formatRelativeAndAbsolute(stash.date, vscode.env.language);
    this.tooltip = stash.message ? `${stash.message}\n${date}` : date;

    this.command = {
      command: 'gitGraphPlus.showStashInGraph',
      title: 'Show Stash in Git Graph+',
      arguments: [{ stash: this.stash, index: this.stash.index }],
    };
  }
}
