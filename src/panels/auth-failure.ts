import * as vscode from 'vscode';
import { findCurrentBranch, findLocalBranch } from '../git/branch-kind';
import type { GitError, GitService } from '../git/git-service';
import { transportFromRemoteUrl } from '../git/git-error-formatter';
import { remoteForge } from '../git/commit-link-rules';
import { mainRemote, trackedOnRemote } from '../git/upstream-ref';
import type { WebviewMessage, ExtensionMessage } from '../utils/message-bus';
import { readCommitLinkSettings } from '../utils/config';
import { t } from '../utils/l10n';
import { hostActions } from '../host/host-actions';
import { copyCommand } from '../host/offer-command';

/**
 * The remote a failed network op talked to, for picking the SSH/HTTPS auth
 * hint: the one the message named, else the one a bare push goes to or, for a
 * fetch or pull, the branch's upstream remote, else the main remote.
 */
export async function remoteOfFailedOp(git: Pick<GitService, 'branches' | 'remotes'>, message: WebviewMessage): Promise<string> {
  const payload = 'payload' in message ? message.payload as { remote?: unknown; branch?: unknown; worktreeBranch?: unknown } | undefined : undefined;
  if (typeof payload?.remote === 'string' && payload.remote) return payload.remote;
  try {
    const [branches, remotes] = await Promise.all([git.branches(), git.remotes()]);
    // A push can name another branch than the current one, and a pull that of a worktree.
    const named = message.type === 'push' ? payload?.branch : message.type === 'pull' ? payload?.worktreeBranch : undefined;
    const branch = typeof named === 'string' && named ? findLocalBranch(branches, named) : findCurrentBranch(branches);
    if (message.type === 'push' && branch?.pushRemote) return branch.pushRemote;
    const names = remotes.map(r => r.name);
    return trackedOnRemote(branch, names)?.remote || (mainRemote(names) ?? 'origin');
  } catch { /* fall back to origin */ }
  return 'origin';
}

/** The command that signs git in to `remoteUrl`'s host, for the forges whose CLI has one. */
function signInCommand(remoteUrl: string, forgeHosts: unknown): string | null {
  const remote = remoteForge(remoteUrl, forgeHosts);
  switch (remote?.forge) {
    case 'github': return remote.host === 'github.com' ? 'gh auth login' : `gh auth login --hostname ${remote.host}`;
    case 'gitlab': return `glab auth login --hostname ${remote.host}`;
    default: return null;
  }
}

/** The message, and the fix with the command it names, to show for an auth failure over `remoteUrl`'s transport.
 *  `forgeHosts` is `gitGraphPlus.repoLinkHosts`. */
export function authFailureText(remoteUrl: string, forgeHosts?: unknown): { message: string; hint: string; command?: string } {
  switch (transportFromRemoteUrl(remoteUrl)) {
    case 'ssh': {
      const command = 'ssh-add ~/.ssh/id_ed25519';
      return { message: t('authFailedSsh'), hint: t('authHintSsh', command), command };
    }
    case 'https': {
      const command = signInCommand(remoteUrl, forgeHosts);
      if (!command) return { message: t('authFailedHttps'), hint: t('authHintHttpsToken') };
      return { message: t('authFailedHttps'), hint: t('authHintHttps', command), command };
    }
    default: return { message: t('authRequired'), hint: '' };
  }
}

/** Explain an authentication failure with a fix for the remote's transport
 *  (SSH key or HTTPS credential helper) and offer a terminal in the
 *  repository at `repoPath`, where the fix (e.g. `gh auth login`) is run, or
 *  the command itself where Git Graph+ can't open one. */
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

  const { message: msg, hint, command } = authFailureText(remoteUrl, readCommitLinkSettings().forgeHosts);
  const { runInTerminal } = hostActions();
  const fix = runInTerminal ? t('openTerminal') : command && t('copyCommand');
  post({ type: 'error', payload: { message: msg } });

  const action = await vscode.window.showErrorMessage(
    `${msg}${hint ? `\n→ ${hint}` : ''}`,
    ...(fix ? [fix] : []),
    t('showError'),
  );
  if (fix && action === fix) {
    if (runInTerminal) runInTerminal('Git Graph+', repoPath);
    else if (command) await copyCommand(command);
  } else if (action === t('showError')) {
    void vscode.window.showErrorMessage(err.stderr.trim());
  }
}
