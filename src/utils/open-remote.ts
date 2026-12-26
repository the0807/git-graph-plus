import * as vscode from 'vscode';
import type { GitService } from '../git/git-service';
import { remoteUrlToRepositoryWebUrl } from '../git/commit-link-rules';
import { pullRequestUrl } from '../git/pull-request-url';
import { trackedOnRemote } from '../git/upstream-ref';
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

/**
 * Opens the page of the remote's host that creates a pull request from
 * `branch`: one on `remote`, or without it a local branch, by its upstream.
 * Throws when it isn't pushed or the host isn't known.
 */
export async function openPullRequestPage(git: GitService, branch: string, remote?: string): Promise<void> {
  const defaultBranch = await git.defaultBranch();
  const source = remote ? { remote, branch, ahead: 0 } : await pushedBranch(git, branch, defaultBranch);
  if (!source) throw new Error(t('pullRequestNotPushed', branch));
  const remoteUrl = await git.getRemoteWebSourceUrl(source.remote);
  const url = pullRequestUrl(remoteUrl, source.branch, defaultBranch, readCommitLinkSettings().forgeHosts);
  if (!url) throw new Error(t('pullRequestHostUnknown', remoteUrl));
  if (source.ahead > 0) void vscode.window.showInformationMessage(t('pullRequestUnpushed', branch, source.ahead));
  // As a string, which VS Code opens as it is: a Uri is decoded and encoded
  // again, and a `#` or `&` in a branch's name doesn't survive that.
  await vscode.env.openExternal(url as unknown as vscode.Uri);
}

/** Where a local branch is on a remote, and how many commits it has that
 *  aren't. A branch started from `origin/main` tracks that until it is pushed:
 *  that isn't its own. */
async function pushedBranch(git: GitService, name: string, defaultBranch: string | null): Promise<{ remote: string; branch: string; ahead: number } | null> {
  const [branches, remotes] = await Promise.all([git.branches(), git.remotes()]);
  const local = branches.find(b => !b.remote && b.name === name);
  const tracked = trackedOnRemote(local, remotes.map(r => r.name));
  if (!local || !tracked || local.upstreamGone) return null;
  const { remote, branch } = tracked;
  if (!remote || (branch !== name && branch === defaultBranch)) return null;
  return { remote, branch, ahead: local.ahead };
}
