import * as vscode from 'vscode';
import type { GitService } from '../git/git-service';
import { CachedTreeProvider } from './cached-tree-provider';
import type { TagInfo, BranchData } from '../git/types';
import { t } from '../utils/l10n';

export class TagsViewProvider extends CachedTreeProvider<TagInfo[], TagItem> {
  constructor(gitService: GitService) { super(gitService, 'tags'); }

  protected read(): Promise<TagInfo[]> { return this.gitService.tags(); }
  protected pick(data: BranchData): TagInfo[] { return data.tags; }
  protected apply(tags: TagInfo[]): void { this.roots = tags.map(t => new TagItem(t)); }

  async getChildren(element?: TagItem): Promise<TagItem[]> {
    return element ? [] : this.rootItems();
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
