import * as vscode from 'vscode';
import type { GitService } from '../git/git-service';
import { remoteUrlToRepositoryWebUrl } from '../git/commit-link-rules';
import { readCommitLinkSettings } from './config';
import { t } from './l10n';

/**
 * Opens a remote's repository page in the browser (Manage Remotes modal and
 * the sidebar Remotes view). Throws when the remote URL doesn't map to a web
 * page, so callers surface it like any other failed operation.
 */
export async function openRemoteInBrowser(git: GitService, remoteName: string): Promise<void> {
  const remoteUrl = await git.getRemoteWebSourceUrl(remoteName);
  const webUrl = remoteUrlToRepositoryWebUrl(remoteUrl, readCommitLinkSettings().forgeHosts);
  if (!webUrl) {
    throw new Error(t('openRemoteRepositoryFailed', remoteUrl));
  }
  await vscode.env.openExternal(vscode.Uri.parse(webUrl));
}
