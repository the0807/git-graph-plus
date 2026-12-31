import { GitError, GitTimeoutError, NoPushRemoteError, RefusedError, type NoPushRemoteReason, type RefusalReason } from '../git/git-service';
import { formatGitError } from '../git/git-error-formatter';
import { ForgeError } from '../pipelines/http';
import type { ForgeErrorKind } from '../pipelines/types';
import { t } from './l10n';

/** Why a push without a named remote was skipped, for the user. */
export function noPushRemoteText(reason: NoPushRemoteReason): string {
  return reason === 'no-remote' ? t('noPushRemote') : t('ambiguousPushRemote');
}

const REFUSAL_TEXT: Record<RefusalReason, (detail: string) => string> = {
  'rebase-list-changed': () => t('rebaseListChanged'),
  'staged-before-squash': () => t('stagedBeforeSquash'),
  'undo-changed': () => t('undoChanged'),
  'worktree-diverged': detail => t('worktreeDiverged', detail),
  'worktree-gone': detail => t('worktreeGone', detail),
  'stash-gone': () => t('stashGone'),
  'remote-url-invalid': () => t('remoteUrlInvalid'),
  'remote-url-unsupported': detail => t('remoteUrlUnsupported', detail),
  'branch-unmerged': detail => t('branchUnmerged', detail),
  'flow-not-initialized': () => t('flowNotInitialized'),
  'flow-type-missing': detail => t('flowTypeMissing', detail),
  'flow-type-stays': detail => t('flowTypeStays', detail),
  'flow-branch-missing': detail => t('flowBranchMissing', detail),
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

/** Which git command it was: the first argument after any `-c <setting>`. */
function gitCommandOf({ args }: GitError): string | undefined {
  let at = 0;
  while (args[at] === '-c') at += 2;
  return args[at];
}

/** The message to show for a failed operation. A GitError shows its cleaned-up
 *  stderr rather than the full "git xxx failed (exit N): ..." text; one that
 *  printed nothing (a hook that exits 1 silently) says which command failed. */
export function errorMessageOf(err: unknown): string {
  if (err instanceof GitTimeoutError) {
    return t('gitTimedOut', gitCommandOf(err) ?? '', Math.round(err.timeoutMs / 1000));
  }
  if (err instanceof GitError) {
    const message = formatGitError(err.stderr);
    if (message) return message;
    return t('gitFailedSilently', gitCommandOf(err) ?? 'git', String(err.exitCode ?? '?'));
  }
  if (err instanceof NoPushRemoteError) return noPushRemoteText(err.reason);
  if (err instanceof RefusedError) return REFUSAL_TEXT[err.reason](err.detail);
  if (err instanceof ForgeError) return FORGE_TEXT[err.kind](err.message);
  return err instanceof Error ? err.message : String(err);
}
