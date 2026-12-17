import * as vscode from 'vscode';
import * as path from 'path';
import type { GitService } from '../git/git-service';
import { toGitUri } from './git-uri';
import { t } from './l10n';
import { stashRef } from '../git/ref-names';

/**
 * Open a stash's changes in VS Code's multi-diff editor, like the built-in
 * `Git: View Stash` (#128). Shared by the sidebar's stash menu and the graph's
 * stash ref menu. `vscode.changes` needs VS Code 1.86+ (the `engines.vscode` floor).
 */
export async function openStashInMultiDiff(
  gitService: GitService,
  stash: { index: number; hash: string; message?: string },
): Promise<void> {
  const name = stashRef(stash.index);
  const entries = await gitService.getStashDiffEntries(stash.hash);
  if (entries.length === 0) {
    void vscode.window.showInformationMessage(t('stashNoChanges', name));
    return;
  }
  const root = gitService.rootPath;
  const resources = entries.map(e => {
    const fullPath = path.join(root, e.path);
    const leftPath = e.oldPath ? path.join(root, e.oldPath) : fullPath;
    return [vscode.Uri.file(fullPath), toGitUri(leftPath, e.leftRef), toGitUri(fullPath, e.rightRef)];
  });
  const title = stash.message ? `${name}: ${stash.message}` : name;
  await vscode.commands.executeCommand('vscode.changes', title, resources);
}
