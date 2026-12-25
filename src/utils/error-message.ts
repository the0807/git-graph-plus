import { GitError, NoPushRemoteError, RefusedError, type NoPushRemoteReason, type RefusalReason } from '../git/git-service';
import { formatGitError } from '../git/git-error-formatter';
import { ForgeError } from '../pipelines/http';
import type { ForgeErrorKind } from '../pipelines/types';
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

const FORGE_TEXT: Record<ForgeErrorKind, (detail: string) => string> = {
  unauthorized: detail => t('pipelineUnauthorized', detail),
  forbidden: detail => t('pipelineForbidden', detail),
  'not-found': detail => t('pipelineNotFound', detail),
  expired: detail => t('pipelineNotFound', detail),
  conflict: () => t('pipelineConflict'),
  'rate-limited': () => t('pipelineRateLimited'),
  offline: () => t('pipelineOffline'),
  failed: detail => t('pipelineFailed', detail),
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
  if (err instanceof ForgeError) return FORGE_TEXT[err.kind](err.message);
  return err instanceof Error ? err.message : String(err);
}
