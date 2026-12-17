import * as vscode from 'vscode';
import { resolveDefaultWorktreePath } from '../../utils/worktree-path';
import { t } from '../../utils/l10n';
import { errorMessageOf } from '../../utils/error-message';
import { GitError } from '../../git/git-service';
import { openStashInMultiDiff } from '../../utils/stash-multi-diff';
import { expandHome } from '../../utils/home';
import type { MessageHandlers } from './context';
import { isFlowType } from '../../git/git-flow';

/** Stashes, worktrees, submodules, Git LFS and Git Flow. */
export const workspaceHandlers = {
  stashSave: async (ctx, message) => {
    const beforeCount = (await ctx.gitService.stashList()).length;
    await ctx.gitService.stashSave(message.payload.message, message.payload.includeUntracked, message.payload.keepIndex);
    const afterCount = (await ctx.gitService.stashList()).length;
    if (afterCount > beforeCount) {
      ctx.postOperationComplete('stashSave');
      void vscode.window.showInformationMessage(t('changesStashed'));
    } else {
      ctx.post({ type: 'error', payload: { message: t('noChangesToStash') } });
    }
    await ctx.refreshAll();
  },

  stashApply: async (ctx, message) => {
    if (message.payload.drop) {
      await ctx.gitService.stashPop(message.payload.index);
    } else {
      await ctx.gitService.stashApply(message.payload.index);
    }
    ctx.postOperationComplete('stashApply');
    void vscode.window.showInformationMessage(t(message.payload.drop ? 'stashPopped' : 'stashApplied'));
    await ctx.refreshAll();
  },

  stashDrop: async (ctx, message) => {
    await ctx.gitService.stashDrop(message.payload.index);
    ctx.postOperationComplete('stashDrop');
    void vscode.window.showInformationMessage(t('stashDropped'));
    await ctx.refreshAll();
  },

  stashBranch: async (ctx, message) => {
    const { name, index } = message.payload;
    await ctx.gitService.stashBranch(name, index);
    ctx.postOperationComplete('stashBranch');
    void vscode.window.showInformationMessage(t('stashBranched', name));
    await ctx.refreshAll();
  },

  openStashInMultiDiff: async (ctx, message) => {
    await openStashInMultiDiff(ctx.gitService, message.payload);
  },

  worktreeAddModalRequest: async (ctx, message) => {
    const defaultPath = await resolveDefaultWorktreePath(ctx.gitService, ctx.gitService.rootPath);
    ctx.postShowModal({ modal: 'addWorktree', defaultPath, startPoint: message.payload.startPoint });
  },

  pickFolder: async (ctx, message) => {
    const { requestId, defaultPath } = message.payload;
    const picked = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: false,
      defaultUri: defaultPath ? vscode.Uri.file(expandHome(defaultPath)) : undefined,
      openLabel: t('selectFolder'),
    });
    ctx.post({ type: 'folderPicked', payload: { requestId, path: picked?.[0]?.fsPath ?? null } });
  },

  worktreeAdd: async (ctx, message) => {
    const wtPath = ctx.assertSafeArgPath(expandHome(message.payload.path), 'worktreeAdd');
    await ctx.gitService.worktreeAdd(wtPath, message.payload.branch, message.payload.newBranch);
    ctx.postOperationComplete('worktreeAdd');
    void vscode.window.showInformationMessage(t('worktreeAdded', message.payload.path));
    await ctx.refreshAll();
  },

  worktreeRemove: async (ctx, message) => {
    await ctx.gitService.worktreeRemove(ctx.assertSafeArgPath(message.payload.path, 'worktreeRemove'));
    // Delete the linked branch after the worktree is removed. Without force,
    // `branch -d` keeps an unmerged branch, as git does; the worktree is gone
    // either way, so a refusal is reported rather than failing the removal.
    const branch = message.payload.deleteBranch;
    if (branch) {
      try {
        await ctx.gitService.deleteBranch(branch, message.payload.forceDeleteBranch === true);
      } catch (err) {
        const notMerged = err instanceof GitError && /not fully merged/.test(err.stderr);
        ctx.post({ type: 'error', payload: { message: notMerged
          ? t('worktreeBranchNotMerged', branch)
          : t('worktreeBranchDeleteFailed', branch, errorMessageOf(err)) } });
      }
    }
    ctx.postOperationComplete('worktreeRemove');
    void vscode.window.showInformationMessage(t('worktreeRemoved'));
    await ctx.refreshAll();
  },

  openWorktreeInNewWindow: async (ctx, message) => {
    const resolved = ctx.assertSafeArgPath(expandHome(message.payload.path), 'openWorktreeInNewWindow');
    const wtUri = vscode.Uri.file(resolved);
    await vscode.commands.executeCommand('vscode.openFolder', wtUri, true);
  },

  // --- Git Flow ---
  checkFlowStatus: async (ctx) => {
    ctx.post({ type: 'flowStatus', payload: await ctx.gitService.flowStatus() });
  },

  flowInit: async (ctx, message) => {
    await ctx.gitService.flowInit(message.payload);
    ctx.postOperationComplete('flowInit');
    await ctx.refreshAll();
  },

  flowAction: async (ctx, message) => {
    const { flowType, action, name } = message.payload;
    if (!isFlowType(flowType)) throw new Error(`Unknown flow type: ${flowType}`);
    if (action === 'start') {
      await ctx.gitService.flowStart(flowType, name);
      ctx.postOperationComplete('flow-start');
    } else if (action === 'finish') {
      await ctx.gitService.flowFinish(flowType, name);
      ctx.postOperationComplete('flow-finish');
    } else {
      throw new Error(`Unknown flow action: ${action}`);
    }
    await ctx.refreshAll();
  },

  getFlowBranches: async (ctx) => {
    const branches = await ctx.gitService.getFlowBranches();
    ctx.post({ type: 'flowBranches', payload: branches });
  },

  // --- Submodule ---
  getSubmodules: async (ctx) => {
    const submodules = await ctx.gitService.submoduleStatus();
    ctx.post({ type: 'submoduleData', payload: submodules });
  },

  submoduleUpdate: async (ctx) => {
    await ctx.gitService.submoduleUpdate();
    ctx.postOperationComplete('submoduleUpdate');
  },

  // --- LFS ---
  getLfsFiles: async (ctx, message) => {
    const recheck = message.payload?.recheckLocks === true;
    if (recheck) { ctx.gitService.resetLfsLocksBackoff(); }
    await ctx.postLfsData(recheck);
  },

  lfsLock: async (ctx, message) => {
    await ctx.gitService.lfsLock(message.payload.file);
    ctx.postOperationComplete('lfsLock');
    await ctx.postLfsData(true);
  },

  lfsUnlock: async (ctx, message) => {
    await ctx.gitService.lfsUnlock(message.payload.file, message.payload.force);
    ctx.postOperationComplete('lfsUnlock');
    await ctx.postLfsData(true);
  },

  // --- Worktree ---
  getWorktrees: async (ctx) => {
    const worktrees = await ctx.gitService.worktreeList();
    ctx.post({ type: 'worktreeData', payload: worktrees });
  },

  pruneWorktrees: async (ctx) => {
    await ctx.gitService.worktreePrune();
    ctx.postOperationComplete('pruneWorktrees');
    await ctx.refreshAll();
  },
} satisfies MessageHandlers;
