import * as vscode from 'vscode';
import { samePath } from '../utils/path';

/** The folder a terminal was opened in, if it was given one. */
function terminalCwd(terminal: vscode.Terminal): string | undefined {
  const options = terminal.creationOptions;
  const cwd = 'cwd' in options ? options.cwd : undefined;
  return typeof cwd === 'string' ? cwd : cwd?.fsPath;
}

/**
 * A terminal named `name` in the repository at `repoPath`: the live one opened
 * there before, else a new one. Matching the folder, not just the name, keeps
 * a terminal left in another repository (before a repo switch) from running
 * this repository's command.
 */
export function repoTerminal(name: string, repoPath: string): vscode.Terminal {
  return vscode.window.terminals.find(t =>
    t.name === name && t.exitStatus === undefined && samePath(terminalCwd(t) ?? '', repoPath),
  ) ?? vscode.window.createTerminal({ name, cwd: repoPath });
}
