import * as vscode from 'vscode';
import type { GitService } from '../git/git-service';
import { CachedTreeProvider } from './cached-tree-provider';
import { t } from '../utils/l10n';
import { stashRef } from '../git/ref-names';
import type { StashEntry, BranchData } from '../git/types';
import { formatRelativeAndAbsolute } from '../utils/relative-date';

export class StashesViewProvider extends CachedTreeProvider<StashEntry[], StashItem> {
  constructor(gitService: GitService) { super(gitService, 'stashes'); }

  protected read(): Promise<StashEntry[]> { return this.gitService.stashList(); }
  protected pick(data: BranchData): StashEntry[] { return data.stashes; }
  protected apply(stashes: StashEntry[]): void { this.roots = stashes.map(s => new StashItem(s)); }

  async getChildren(element?: StashItem): Promise<StashItem[]> {
    return element ? [] : this.rootItems();
  }
}

class StashItem extends vscode.TreeItem {
  constructor(public readonly stash: StashEntry) {
    super(stashRef(stash.index), vscode.TreeItemCollapsibleState.None);
    this.contextValue = 'stash';
    this.iconPath = new vscode.ThemeIcon('archive');
    this.description = stash.message || '';
    // Readable date instead of the raw ISO string.
    const date = formatRelativeAndAbsolute(stash.date, vscode.env.language);
    this.tooltip = stash.message ? `${stash.message}\n${date}` : date;

    this.command = {
      command: 'gitGraphPlus.showStashInGraph',
      title: t('showInGraph'),
      arguments: [{ stash: this.stash, index: this.stash.index }],
    };
  }
}
