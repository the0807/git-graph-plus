import * as vscode from 'vscode';
import { GIT_FLOW_DOWNLOAD_URL, gitFlowInstallPlan } from '../utils/git-flow-installer';
import { t } from '../utils/l10n';
import { hostActions } from '../host/host-actions';
import { copyCommand } from '../host/offer-command';

/**
 * Offer to install git-flow-next: with the package manager found here, in a
 * terminal once the user has seen the command and agreed (or by copying it,
 * without a terminal), else from its download page.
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

  const { runInTerminal } = hostActions();
  const detail = [t(runInTerminal ? 'flowInstallCommand' : 'commandToRun', plan.command)];
  if (plan.replaces) detail.push(t('flowInstallReplaces', plan.replaces));
  if (process.platform === 'win32') detail.push(t('flowInstallRestart'));
  const run = t(runInTerminal ? 'flowInstallRun' : 'copyCommand');
  const choice = await vscode.window.showInformationMessage(
    t('flowInstallTitle'), { modal: true, detail: detail.join('\n\n') }, run, download);
  if (choice === download) {
    await vscode.env.openExternal(vscode.Uri.parse(GIT_FLOW_DOWNLOAD_URL));
  } else if (choice === run) {
    if (runInTerminal) runInTerminal('Git Flow', repoPath, plan.command);
    else await copyCommand(plan.command);
  }
}
