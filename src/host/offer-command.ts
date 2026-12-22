import * as vscode from 'vscode';
import { t } from '../utils/l10n';
import { hostActions } from './host-actions';

export async function copyCommand(command: string): Promise<void> {
  await vscode.env.clipboard.writeText(command);
  void vscode.window.showInformationMessage(t('copiedToClipboard'));
}

/** Run `command` in a terminal of the repository, or have the user do it
 *  where Git Graph+ can't open one. */
export async function runOrOfferCommand(name: string, repoPath: string, command: string): Promise<void> {
  const { runInTerminal } = hostActions();
  if (runInTerminal) {
    runInTerminal(name, repoPath, command);
  } else if (await vscode.window.showInformationMessage(t('commandToRun', command), t('copyCommand'))) {
    await copyCommand(command);
  }
}
