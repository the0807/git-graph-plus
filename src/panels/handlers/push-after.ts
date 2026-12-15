import * as vscode from 'vscode';
import { errorMessageOf } from '../../utils/error-message';
import { t, type L10nKey } from '../../utils/l10n';
import type { PanelContext } from './context';

/** What the optional "push after" follow-up of an operation did. */
export type PushAfterOutcome = 'pushed' | 'no-remote' | 'failed';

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
    return result.pushed ? 'pushed' : 'no-remote';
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
  else if (outcome === 'no-remote') text = t('pushAfterSkippedNoRemote', messages.done);
  void vscode.window.showInformationMessage(text);
}
