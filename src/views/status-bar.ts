import * as vscode from 'vscode';
import { t } from '../utils/l10n';

export class StatusBarManager implements vscode.Disposable {
  private statusItem: vscode.StatusBarItem;
  private disposables: vscode.Disposable[] = [];

  constructor() {
    // An id and name let users hide or show this item by name from the status
    // bar's context menu, separately from other extensions' items.
    this.statusItem = vscode.window.createStatusBarItem(
      'gitGraphPlus.open',
      vscode.StatusBarAlignment.Right,
      0
    );
    this.statusItem.name = 'Git Graph+';
    this.statusItem.text = '$(git-merge)';
    this.statusItem.command = 'gitGraphPlus.open';
    // Worded like the command, so every Git Graph+ icon says the same.
    this.statusItem.tooltip = t('openGitGraphPlus');
    this.disposables.push(this.statusItem);

    this.statusItem.show();
  }

  dispose(): void {
    this.disposables.forEach(d => d.dispose());
  }
}
