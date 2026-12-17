import * as vscode from 'vscode';
import { buildClassicRebaseCommand } from '../../git/classic-rebase';
import { t } from '../../utils/l10n';
import { logWarning } from '../../utils/log';
import type { MessageHandlers, PanelContext } from './context';
import { announceWithPush, pushAfter } from './push-after';
import { checkoutOptionsFor, setAsideLocalChanges } from '../local-changes';

/**
 * Re-posts which of the operation's conflicted files are resolved, while an
 * operation is still in progress. Without known conflicts there is nothing to report.
 */
async function postConflictStatus(ctx: PanelContext): Promise<void> {
  if (ctx.allConflictFiles.length === 0) return;
  const [stillConflicting, opState] = await Promise.all([
    ctx.gitService.getConflictFiles(),
    ctx.gitService.getOperationState(),
  ]);
  if (!opState.type) return;
  const conflictSet = new Set(stillConflicting);
  ctx.post({
    type: 'conflictData',
    payload: {
      operation: opState.type,
      files: ctx.allConflictFiles.map(f => ({ path: f, resolved: !conflictSet.has(f) })),
    },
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
    await ctx.refreshAll('full', { revealHead: true });
  },

  dragRebase: async (ctx, message) => {
    // Drag A onto B = rebase A onto B, leaving A current. Check out the
    // source directly (not via the checkout message) so no "Checked out"
    // notification fires — only the rebase result is announced.
    await setAsideLocalChanges(ctx.gitService, message.payload.localChanges);
    const dragCurrent = (await ctx.gitService.branches()).find(b => b.current)?.name;
    if (dragCurrent !== message.payload.source) {
      await ctx.gitService.checkout(message.payload.source, checkoutOptionsFor(message.payload.localChanges));
    }
    await ctx.gitService.rebase(message.payload.target);
    ctx.postOperationComplete('rebase');
    void vscode.window.showInformationMessage(
      t('rebasedBranchOnto', message.payload.source, message.payload.target),
    );
    await ctx.refreshAll('full', { revealHead: true });
  },

  dragMerge: async (ctx, message) => {
    // Drag A onto B = merge A into B (always --no-ff), leaving B current.
    // Check out the target directly so no "Checked out" notification fires.
    await setAsideLocalChanges(ctx.gitService, message.payload.localChanges);
    const mergeCurrent = (await ctx.gitService.branches()).find(b => b.current)?.name;
    if (mergeCurrent !== message.payload.target) {
      await ctx.gitService.checkout(message.payload.target, checkoutOptionsFor(message.payload.localChanges));
    }
    await ctx.gitService.merge(message.payload.source, { noFf: true });
    ctx.postOperationComplete('merge');
    void vscode.window.showInformationMessage(
      t('mergedBranchInto', message.payload.source, message.payload.target),
    );
    await ctx.refreshAll();
  },

  abortRebase: async (ctx) => {
    await ctx.gitService.abortRebase();
    ctx.postOperationComplete('abortRebase');
    await ctx.refreshAll();
  },

  continueRebase: async (ctx) => {
    await ctx.gitService.continueRebase();
    ctx.postOperationComplete('continueRebase');
    await ctx.refreshAll('full', { revealHead: true });
  },

  skipRebase: async (ctx) => {
    await ctx.gitService.skipRebase();
    ctx.postOperationComplete('skipRebase');
    await ctx.refreshAll('full', { revealHead: true });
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
    await ctx.refreshAll('full', { revealHead: true });
  },

  runClassicRebase: (ctx, message) => {
    const command = buildClassicRebaseCommand(message.payload.base);
    if (!command) { return; }
    const name = 'Git Graph+ Rebase';
    const terminal =
      vscode.window.terminals.find(t => t.name === name && t.exitStatus === undefined)
      ?? vscode.window.createTerminal({ name, cwd: ctx.repoPath });
    terminal.show();
    terminal.sendText(command, true);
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
  bisectStart: async (ctx, message) => {
    const result = await ctx.gitService.bisectStart(message.payload.bad, message.payload.good);
    ctx.postOperationComplete('bisectStart');
    ctx.post({ type: 'bisectResult', payload: { message: result } });
    await ctx.refreshAll();
  },

  bisectGood: async (ctx, message) => {
    const result = await ctx.gitService.bisectGood(message.payload.ref);
    ctx.post({ type: 'bisectResult', payload: { message: result } });
    await ctx.refreshAll();
  },

  bisectBad: async (ctx, message) => {
    const result = await ctx.gitService.bisectBad(message.payload.ref);
    ctx.post({ type: 'bisectResult', payload: { message: result } });
    await ctx.refreshAll();
  },

  bisectSkip: async (ctx) => {
    const result = await ctx.gitService.bisectSkip();
    ctx.post({ type: 'bisectResult', payload: { message: result } });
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
    await ctx.refreshAll('full', { revealHead: continuingRebase });
  },

  abortOperation: async (ctx) => {
    await ctx.gitService.abortOperation();
    ctx.allConflictFiles = [];
    ctx.postOperationComplete('abort');
    await ctx.refreshAll();
  },

  openConflictFile: async (ctx, message) => {
    const fullPath = ctx.resolveRepoRelativePath(message.payload.file, 'openConflictFile');
    const fileUri = vscode.Uri.file(fullPath);
    // Follow the native git.mergeEditor preference (#67): only try the
    // 3-way merge editor when it is enabled (the VS Code default).
    const useMergeEditor = vscode.workspace.getConfiguration('git').get<boolean>('mergeEditor', true);
    if (useMergeEditor) {
      // Try to open in VS Code's 3-way merge editor, fallback to normal editor
      try {
        await vscode.commands.executeCommand('git.openMergeEditor', fileUri);
      } catch {
        await vscode.window.showTextDocument(fileUri);
      }
    } else {
      await vscode.window.showTextDocument(fileUri);
    }
  },
} satisfies MessageHandlers;
