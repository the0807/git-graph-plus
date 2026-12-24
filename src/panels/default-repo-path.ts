import * as vscode from 'vscode';

/** The folder to open the graph on when nobody named one: the active editor's
 *  workspace folder, else the first one. */
export function defaultRepoPath(): string | undefined {
  const editor = vscode.window.activeTextEditor;
  const folder = editor && vscode.workspace.getWorkspaceFolder(editor.document.uri);
  return folder?.uri.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}
