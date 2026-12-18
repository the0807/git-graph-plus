import * as vscode from 'vscode';

/**
 * `p` in VS Code's own `fsPath` form, the one every repo path the panel and
 * the sidebar keep is written in. git's `rev-parse --show-toplevel` gives
 * forward slashes (and a lowercase drive on Windows) where VS Code uses
 * backslashes; a path kept as git wrote it never matches the dropdown's
 * entries or the other side's copy (#30).
 */
export function canonicalFsPath(p: string): string {
  return vscode.Uri.file(p).fsPath;
}
