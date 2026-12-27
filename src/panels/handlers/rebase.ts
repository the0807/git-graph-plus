import * as vscode from 'vscode';
import { buildClassicRebaseCommand } from '../../git/classic-rebase';
import { t } from '../../utils/l10n';
import { logWarning } from '../../utils/log';
import type { MessageHandlers, PanelContext } from './context';
import { announceWithPush, pushAfter } from './push-after';
import { headRef } from '../../git/ref-names';
import { switchToBranch } from '../local-changes';
import { conflictFileStatuses } from '../conflict-state';
import { hostActions } from '../../host/host-actions';
import { runOrOfferCommand } from '../../host/offer-command';

/**
 * Re-posts which of the conflicted files are resolved, or that the conflict is
 * over. Without known conflicts there is nothing to report.
 */
async function postConflictStatus(ctx: PanelContext): Promise<void> {
  if (ctx.allConflictFiles.length === 0) return;
  const [stillConflicting, opState] = await Promise.all([
    ctx.gitService.getConflictFiles(),
    ctx.gitService.getOperationState(),
  ]);
  if (!opState.type && stillConflicting.length === 0) {
    // Ended elsewhere, or the last file conflicting with local changes was staged.
    ctx.allConflictFiles = [];
    ctx.postOperationComplete('merge');
    return;
  }
  ctx.post({
    type: 'conflictData',
    payload: { operation: opState.type ?? 'local-changes', files: conflictFileStatuses(ctx.allConflictFiles, stillConflicting) },
  });
}

/** Rebase (plain, drag and interactive), conflict resolution and bisect. */
export const rebaseHandlers = {
  rebase: async (ctx, message) => {
    await ctx.gitService.rebase(message.payload.onto, { autostash: message.payload.autostash });
    // Optional follow-up: push the rebased branch. Rebase rewrites history,
    // so this force-pushes with --force-with-lease.
    const pushOutcome = message.payload.pushAfter ? await pushAfter(ctx, 'pushAfterRebaseFailed', 'with-lease') : null;
    ctx.postOperationComplete('rebase');
    const onto = await ctx.abbrev(message.payload.onto);
    announceWithPush(pushOutcome, { done: t('rebased', onto), pushed: t('rebasedAndPushed', onto) });
    await ctx.refreshAll('full', { showHead: 'scroll' });
  },

  dragRebase: async (ctx, message) => {
    // Drag A onto B = rebase A onto B, leaving A current.
    await switchToBranch(ctx.gitService, message.payload.source, message.payload.localChanges);
    await ctx.gitService.rebase(headRef(message.payload.target));
    ctx.postOperationComplete('rebase');
    void vscode.window.showInformationMessage(
      t('rebasedBranchOnto', message.payload.source, message.payload.target),
    );
    await ctx.refreshAll('full', { showHead: 'scroll' });
  },

  dragMerge: async (ctx, message) => {
    // Drag A onto B = merge A into B, leaving B current.
    await switchToBranch(ctx.gitService, message.payload.target, message.payload.localChanges);
    const { source, target, mode } = message.payload;
    const outcome = await ctx.gitService.merge(headRef(source), { noFf: mode === 'no-ff', squash: mode === 'squash' });
    ctx.postOperationComplete('merge');
    void vscode.window.showInformationMessage(
      outcome === 'up-to-date' ? t('mergeUpToDate', source) : t('mergedBranchInto', source, target),
    );
    await ctx.refreshAll('full', { showHead: 'tint' });
  },

  interactiveRebase: async (ctx, message) => {
    await ctx.gitService.interactiveRebase(message.payload.base, message.payload.todos, { autostash: message.payload.autostash });
    ctx.postOperationComplete('interactiveRebase');
    // A squash routes through this same backend; surface a dedicated
    // confirmation, otherwise a generic one so the rebase never completes
    // silently.
    if (message.payload.squashCount) {
      void vscode.window.showInformationMessage(t('squashed', String(message.payload.squashCount)));
    } else {
      void vscode.window.showInformationMessage(t('interactiveRebaseComplete'));
    }
    await ctx.refreshAll('full', { showHead: 'scroll' });
  },

  runClassicRebase: async (ctx, message) => {
    const command = buildClassicRebaseCommand(message.payload.base);
    if (!command) { return; }
    await runOrOfferCommand('Git Graph+ Rebase', ctx.repoPath, command);
  },

  getRebaseCommits: async (ctx, message) => {
    const { base, requestId } = message.payload;
    // On failure the editor says the list couldn't be read instead of spinning.
    const reply = await ctx.gitService.getRebaseCommits(base)
      .then(commits => ({ commits, failed: false }))
      .catch((err: unknown) => {
        logWarning('reading the commits to rebase failed', err);
        return { commits: [], failed: true };
      });
    ctx.post({ type: 'rebaseCommitsData', payload: { requestId, ...reply } });
  },

  // --- Bisect ---
  // The full refresh after each step posts the new bisectState.
  bisectStart: async (ctx, message) => {
    await ctx.gitService.bisectStart(message.payload.bad, message.payload.good);
    ctx.postOperationComplete('bisectStart');
    await ctx.refreshAll();
  },

  bisectGood: async (ctx, message) => {
    await ctx.gitService.bisectGood(message.payload.ref);
    await ctx.refreshAll();
  },

  bisectBad: async (ctx, message) => {
    await ctx.gitService.bisectBad(message.payload.ref);
    await ctx.refreshAll();
  },

  bisectSkip: async (ctx, message) => {
    await ctx.gitService.bisectSkip(message.payload.ref);
    await ctx.refreshAll();
  },

  bisectReset: async (ctx) => {
    await ctx.gitService.bisectReset();
    ctx.postOperationComplete('bisectReset');
    await ctx.refreshAll();
  },

  stageFile: async (ctx, message) => {
    await ctx.gitService.stageFile(message.payload.file);
    await postConflictStatus(ctx);
  },

  refreshConflicts: async (ctx) => {
    await postConflictStatus(ctx);
  },

  continueOperation: async (ctx) => {
    // Read before continuing: a rebase that finishes leaves no state behind.
    const continuingRebase = (await ctx.gitService.getOperationState()).type === 'rebase';
    await ctx.gitService.continueOperation();
    // A step can succeed without finishing the operation: `rebase --continue`
    // stops at the next `edit` commit with exit 0. Report what git actually
    // left behind, not a blanket success. (A new conflict exits non-zero and
    // is reported by the catch below.)
    const opState = await ctx.gitService.getOperationState();
    ctx.allConflictFiles = [];
    if (opState.type === 'rebase') {
      ctx.post({ type: 'operationPaused', payload: { operation: 'rebase' } });
    } else {
      ctx.postOperationComplete('continue');
    }
    await ctx.refreshAll('full', { showHead: continuingRebase ? 'scroll' : 'tint' });
  },

  abortOperation: async (ctx) => {
    await ctx.gitService.abortOperation();
    ctx.allConflictFiles = [];
    ctx.postOperationComplete('abort');
    await ctx.refreshAll();
  },

  openConflictFile: async (ctx, message) => {
    const fullPath = ctx.resolveRepoRelativePath(message.payload.file, 'openConflictFile');
    await hostActions().openConflictFile(fullPath);
  },
} satisfies MessageHandlers;
