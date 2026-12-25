import * as vscode from 'vscode';
import { errorMessageOf, noPushRemoteText } from '../../utils/error-message';
import type { NoPushRemoteReason } from '../../git/git-service';
import { t, type L10nKey } from '../../utils/l10n';
import type { PanelContext } from './context';

/** What the optional "push after" follow-up of an operation did. */
export type PushAfterOutcome = 'pushed' | NoPushRemoteReason | 'failed';

/**
 * Pushes the current branch as the follow-up of an operation that already
 * succeeded (merge, rebase, amend, cherry-pick, revert). A failure is
 * non-fatal: it is reported with `failedMessageId` (whose {0} is the error)
 * and the operation itself still counts as done.
 */
export async function pushAfter(
  ctx: PanelContext,
  failedMessageId: L10nKey,
  force?: 'with-lease',
): Promise<PushAfterOutcome> {
  try {
    const result = await ctx.gitService.pushCurrentBranch({ force });
    if (result.pushed) {
      ctx.onPushed(['HEAD']);
      return 'pushed';
    }
    // Several remotes and none configured: let the user pick in the Push modal.
    if (result.reason === 'ambiguous-remote') ctx.postShowModal({ modal: 'push' });
    return result.reason;
  } catch (err) {
    ctx.post({ type: 'error', payload: { message: t(failedMessageId, errorMessageOf(err)) } });
    return 'failed';
  }
}

/**
 * Announces an operation, mentioning its follow-up push when there was one.
 * `outcome` is null when no push was asked for; a failed push was already
 * reported by `pushAfter`, so it falls back to the plain message.
 */
export function announceWithPush(
  outcome: PushAfterOutcome | null,
  messages: { done: string; pushed: string },
): void {
  let text = messages.done;
  if (outcome === 'pushed') text = messages.pushed;
  else if (outcome === 'no-remote' || outcome === 'ambiguous-remote') text = t('pushAfterSkipped', messages.done, noPushRemoteText(outcome));
  void vscode.window.showInformationMessage(text);
}
