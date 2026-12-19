import * as vscode from 'vscode';
import { GIT_FLOW_DOWNLOAD_URL, gitFlowInstallPlan } from '../utils/git-flow-installer';
import { t } from '../utils/l10n';
import { repoTerminal } from './repo-terminal';

/**
 * Offer to install git-flow-next: with the package manager found here, in a
 * terminal once the user has seen the command and agreed, else from its
 * download page.
 */
export async function installGitFlow(repoPath: string): Promise<void> {
  const plan = gitFlowInstallPlan();
  const download = t('flowInstallDownload');
  if (!plan) {
    const choice = await vscode.window.showInformationMessage(
      t('flowInstallTitle'), { modal: true, detail: t('flowInstallManual') }, download);
    if (choice === download) await vscode.env.openExternal(vscode.Uri.parse(GIT_FLOW_DOWNLOAD_URL));
    return;
  }

  const detail = [t('flowInstallCommand', plan.command)];
  if (plan.replaces) detail.push(t('flowInstallReplaces', plan.replaces));
  if (process.platform === 'win32') detail.push(t('flowInstallRestart'));
  const run = t('flowInstallRun');
  const choice = await vscode.window.showInformationMessage(
    t('flowInstallTitle'), { modal: true, detail: detail.join('\n\n') }, run, download);
  if (choice === download) {
    await vscode.env.openExternal(vscode.Uri.parse(GIT_FLOW_DOWNLOAD_URL));
  } else if (choice === run) {
    const terminal = repoTerminal('Git Flow', repoPath);
    terminal.show();
    terminal.sendText(plan.command);
  }
}
