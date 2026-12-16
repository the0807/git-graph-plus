import * as vscode from 'vscode';
import { GitService } from '../git/git-service';
import type { TagInfo, BranchData } from '../git/types';
import { t } from '../utils/l10n';
import { runInBackground } from '../utils/background';

export class TagsViewProvider implements vscode.TreeDataProvider<TagItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<TagItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private cache: TagItem[] | null = null;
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
    try { this.cache = (await this.gitService.tags()).map(t => new TagItem(t)); }
    catch { /* keep old cache */ }
    if (id === this.fetchId) { this.pending = null; this._onDidChangeTreeData.fire(); }
  }

  /** Show what the graph panel just read, without asking git again. */
  show(data: BranchData): void {
    ++this.fetchId; // a fetch still running is older
    this.cache = data.tags.map(t => new TagItem(t));
    this.pending = null;
    this._onDidChangeTreeData.fire();
  }

  dispose(): void { this._onDidChangeTreeData.dispose(); }

  getTreeItem(element: TagItem): vscode.TreeItem { return element; }

  async getChildren(element?: TagItem): Promise<TagItem[]> {
    if (element) return [];
    if (this.cache) return this.cache;
    try { this.cache = (await this.gitService.tags()).map(t => new TagItem(t)); }
    catch { /* ignore */ }
    return this.cache ?? [];
  }
}

class TagItem extends vscode.TreeItem {
  constructor(public readonly tag: TagInfo) {
    super(tag.name, vscode.TreeItemCollapsibleState.None);
    this.contextValue = 'tag';
    this.iconPath = new vscode.ThemeIcon('tag');
    // Already abbreviated by git (%(objectname:short)), honouring core.abbrev.
    this.description = tag.hash;
    this.tooltip = tag.message ? `${tag.name}: ${tag.message}` : tag.name;

    this.command = {
      command: 'gitGraphPlus.showRefInGraph',
      title: t('showInGraph'),
      arguments: [{ hash: this.tag.hash }],
    };
  }
}
