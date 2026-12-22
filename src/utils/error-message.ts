import { GitError, NoPushRemoteError, RefusedError, type NoPushRemoteReason, type RefusalReason } from '../git/git-service';
import { formatGitError } from '../git/git-error-formatter';
import { t } from './l10n';

/** Why a push without a named remote was skipped, for the user. */
export function noPushRemoteText(reason: NoPushRemoteReason): string {
  return reason === 'no-remote' ? t('noPushRemote') : t('ambiguousPushRemote');
}

const REFUSAL_TEXT: Record<RefusalReason, () => string> = {
  'rebase-list-changed': () => t('rebaseListChanged'),
  'staged-before-squash': () => t('stagedBeforeSquash'),
  'stash-gone': () => t('stashGone'),
};

/** The message to show for a failed operation. A GitError shows its cleaned-up
 *  stderr rather than the full "git xxx failed (exit N): ..." text; one that
 *  printed nothing (a hook that exits 1 silently) says which command failed. */
export function errorMessageOf(err: unknown): string {
  if (err instanceof GitError) {
    const message = formatGitError(err.stderr);
    if (message) return message;
    return t('gitFailedSilently', err.args[0] ?? 'git', String(err.exitCode ?? '?'));
  }
  if (err instanceof NoPushRemoteError) return noPushRemoteText(err.reason);
  if (err instanceof RefusedError) return REFUSAL_TEXT[err.reason]();
  return err instanceof Error ? err.message : String(err);
}
