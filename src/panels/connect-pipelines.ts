import * as vscode from 'vscode';
import { hostActions } from '../host/host-actions';
import { runOrOfferCommand } from '../host/offer-command';
import { CLI_DOWNLOAD_URLS, cliInstallCommand, cliLoginCommand } from '../pipelines/cli';
import type { ConnectHow } from '../pipelines/types';
import { logWarning } from '../utils/log';
import type { PanelContext } from './handlers';

/** Help the user connect to the forge the Pipelines tab couldn't: sign in
 *  with the editor's account, or install or sign in to its program. */
export async function connectPipelines(ctx: Pick<PanelContext, 'pipelines' | 'repoPath'>, how: ConnectHow): Promise<void> {
  const { missing } = ctx.pipelines;
  if (how === 'install' || how === 'login') {
    if (!missing) return;
    const { cli, host } = missing;
    const command = how === 'login' ? cliLoginCommand(cli, host) : cliInstallCommand(cli);
    if (command) await runOrOfferCommand(cli, ctx.repoPath, command);
    else await vscode.env.openExternal(vscode.Uri.parse(CLI_DOWNLOAD_URLS[cli]));
    return;
  }
  if (how === 'sign-in') {
    try {
      await hostActions().githubSession?.(true);
    } catch (err) {
      // How VS Code says that the user closed the prompt.
      logWarning('signing in to GitHub failed', err);
      return;
    }
  }
  await ctx.pipelines.reconnect();
}
