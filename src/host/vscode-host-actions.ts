import * as path from 'path';
import * as vscode from 'vscode';
import { openCompareDiffInEditor, openDiffInEditor, openFileInEditor, openWorktreeDiffInEditor, previewFileInEditor } from '../panels/open-in-editor';
import { repoTerminal } from '../panels/repo-terminal';
import { t } from '../utils/l10n';
import { openStashInMultiDiff } from '../utils/stash-multi-diff';
import { previewableExtensions } from './file-previews';
import type { HostActions } from './host-actions';

export const vscodeHostActions: HostActions = {
  openFile: openFileInEditor,

  preview: {
    extensions: previewableExtensions,
    onDidChange: listener => vscode.extensions.onDidChange(listener),
    open: previewFileInEditor,
  },

  openDiff: (host, target) => {
    if ('worktree' in target) return openWorktreeDiffInEditor(host, target.worktree, target);
    return 'commitHash' in target
      ? openDiffInEditor(host, target.file, target.commitHash, target.oldPath)
      : openCompareDiffInEditor(host, target.file, target.from, target.to, target.oldPath);
  },

  openStashDiff: openStashInMultiDiff,

  openConflictFile: async fullPath => {
    const fileUri = vscode.Uri.file(fullPath);
    // Follow the native git.mergeEditor preference (#67): only try the
    // 3-way merge editor when it is enabled (the VS Code default).
    if (vscode.workspace.getConfiguration('git').get<boolean>('mergeEditor', true)) {
      try {
        await vscode.commands.executeCommand('git.openMergeEditor', fileUri);
        return;
      } catch { /* no merge editor for it: open it as text */ }
    }
    await vscode.window.showTextDocument(fileUri);
  },

  openWorktree: async folder => {
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(folder), { forceNewWindow: true });
  },

  // VS Code's own Explorer action: shows the path in Finder / Explorer / the
  // Linux file manager the same way on every platform.
  revealInFileManager: async fullPath => {
    await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(fullPath));
  },

  saveFile: async ({ folder, name, content, encoding }) => {
    const uri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(folder, name)),
      filters: { [t('patchFiles')]: ['patch'] },
    });
    if (uri) await vscode.workspace.fs.writeFile(uri, Buffer.from(content, encoding));
  },

  pickFolder: async from => {
    const picked = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: false,
      defaultUri: from ? vscode.Uri.file(from) : undefined,
      openLabel: t('selectFolder'),
    });
    return picked?.[0]?.fsPath ?? null;
  },

  githubSession: async interactive => {
    // `repo`: the least that reads a private repository's runs and starts them again.
    const session = await vscode.authentication.getSession('github', ['repo'], interactive ? { createIfNone: true } : { silent: true });
    return session?.accessToken ?? null;
  },

  runInTerminal: (name, repoPath, command) => {
    const terminal = repoTerminal(name, repoPath);
    terminal.show();
    if (command) terminal.sendText(command);
  },
};
