import * as vscode from 'vscode';
import type { GitError, GitService } from '../git/git-service';
import { transportFromRemoteUrl } from '../git/git-error-formatter';
import { splitUpstreamRef } from '../git/upstream-ref';
import type { WebviewMessage, ExtensionMessage } from '../utils/message-bus';
import { t } from '../utils/l10n';
import { hostActions } from '../host/host-actions';

/**
 * The remote a failed network op talked to, for picking the SSH/HTTPS auth
 * hint: the one the message named, else the one a bare push goes to or, for a
 * fetch or pull, the current branch's upstream remote, else origin.
 */
export async function remoteOfFailedOp(git: Pick<GitService, 'branches' | 'remotes'>, message: WebviewMessage): Promise<string> {
  const payload = 'payload' in message ? message.payload as { remote?: unknown } | undefined : undefined;
  if (typeof payload?.remote === 'string' && payload.remote) return payload.remote;
  try {
    const [branches, remotes] = await Promise.all([git.branches(), git.remotes()]);
    const current = branches.find(b => b.current && !b.remote);
    if (message.type === 'push' && current?.pushRemote) return current.pushRemote;
    const upstream = current?.upstream;
    if (upstream) {
      const { remote } = splitUpstreamRef(upstream, remotes.map(r => r.name));
      if (remote) return remote;
    }
  } catch { /* fall back to origin */ }
  return 'origin';
}

/** The message and fix to show for an auth failure over `remoteUrl`'s transport. */
export function authFailureText(remoteUrl: string): { message: string; hint: string } {
  switch (transportFromRemoteUrl(remoteUrl)) {
    case 'ssh': return { message: t('authFailedSsh'), hint: t('authHintSsh', 'ssh-add ~/.ssh/id_ed25519') };
    case 'https': return { message: t('authFailedHttps'), hint: t('authHintHttps', 'gh auth login') };
    default: return { message: t('authRequired'), hint: '' };
  }
}

/** Explain an authentication failure with a fix for the remote's transport
 *  (SSH key or HTTPS credential helper) and offer a terminal in the
 *  repository at `repoPath`, where the fix (e.g. `gh auth login`) is run. */
export async function showAuthFailure(
  git: Pick<GitService, 'branches' | 'remotes' | 'getRemoteUrl'>,
  repoPath: string,
  post: (msg: ExtensionMessage) => void,
  err: GitError,
  message: WebviewMessage,
): Promise<void> {
  let remoteUrl = '';
  try {
    remoteUrl = await git.getRemoteUrl(await remoteOfFailedOp(git, message));
  } catch { /* no such remote: the generic hint below still applies */ }

  const { message: msg, hint } = authFailureText(remoteUrl);
  post({ type: 'error', payload: { message: msg } });

  const action = await vscode.window.showErrorMessage(
    `${msg}${hint ? `\n→ ${hint}` : ''}`,
    t('openTerminal'),
    t('showError'),
  );
  if (action === t('openTerminal')) {
    hostActions().runInTerminal?.('Git Graph+', repoPath);
  } else if (action === t('showError')) {
    void vscode.window.showErrorMessage(err.stderr.trim());
  }
}
