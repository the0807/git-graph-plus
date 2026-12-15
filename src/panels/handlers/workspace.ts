import * as vscode from 'vscode';
import { resolveDefaultWorktreePath } from '../../utils/worktree-path';
import { t } from '../../utils/l10n';
import { openStashInMultiDiff } from '../../utils/stash-multi-diff';
import type { MessageHandlers } from './context';

/** Stashes, worktrees, submodules, Git LFS and Git Flow. */
export const workspaceHandlers = {
  stashSave: async (ctx, message) => {
    const beforeCount = (await ctx.gitService.stashList()).length;
    await ctx.gitService.stashSave(message.payload.message, message.payload.includeUntracked, message.payload.keepIndex);
    const afterCount = (await ctx.gitService.stashList()).length;
    if (afterCount > beforeCount) {
      ctx.postOperationComplete('stashSave');
      vscode.window.showInformationMessage(t('changesStashed'));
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
    vscode.window.showInformationMessage(t(message.payload.drop ? 'stashPopped' : 'stashApplied'));
    await ctx.refreshAll();
  },

  stashDrop: async (ctx, message) => {
    await ctx.gitService.stashDrop(message.payload.index);
    ctx.postOperationComplete('stashDrop');
    vscode.window.showInformationMessage(t('stashDropped'));
    await ctx.refreshAll();
  },

  stashRename: async (ctx, message) => {
    await ctx.gitService.stashRename(message.payload.index, message.payload.message);
    await ctx.refreshAll();
  },

  openStashInMultiDiff: async (ctx, message) => {
    await openStashInMultiDiff(ctx.gitService, message.payload);
  },

  worktreeAddModalRequest: async (ctx, message) => {
    const defaultPath = await resolveDefaultWorktreePath(ctx.gitService, ctx.gitService.rootPath);
    ctx.postShowModal({ modal: 'addWorktree', defaultPath, startPoint: message.payload.startPoint });
  },

  worktreeAdd: async (ctx, message) => {
    const homeDir = process.env.HOME || process.env.USERPROFILE || '';
    const wtPath = ctx.assertSafeArgPath(
      message.payload.path.replace(/^~/, homeDir),
      'worktreeAdd',
    );
    await ctx.gitService.worktreeAdd(wtPath, message.payload.branch, message.payload.newBranch);
    ctx.postOperationComplete('worktreeAdd');
    vscode.window.showInformationMessage(t('worktreeAdded', message.payload.path));
    await ctx.refreshAll();
  },

  worktreeRemove: async (ctx, message) => {
    await ctx.gitService.worktreeRemove(message.payload.path);
    // Delete linked branch after worktree is removed
    if (message.payload.deleteBranch) {
      await ctx.gitService.deleteBranch(message.payload.deleteBranch, true);
    }
    ctx.postOperationComplete('worktreeRemove');
    vscode.window.showInformationMessage(t('worktreeRemoved'));
    await ctx.refreshAll();
  },

  openWorktreeInNewWindow: async (ctx, message) => {
    const resolved = ctx.assertSafeArgPath(
      message.payload.path.replace(/^~/, process.env.HOME || process.env.USERPROFILE || ''),
      'openWorktreeInNewWindow',
    );
    const wtUri = vscode.Uri.file(resolved);
    await vscode.commands.executeCommand('vscode.openFolder', wtUri, true);
  },

  // --- Git Flow ---
  checkFlowStatus: async (ctx) => {
    const installed = await ctx.gitService.isFlowInstalled();
    let initialized = false;
    let config = null;
    if (installed) {
      initialized = await ctx.gitService.isFlowInitialized();
      if (initialized) {
        config = await ctx.gitService.getFlowConfig();
      }
    }
    ctx.post({ type: 'flowStatus', payload: { installed, initialized, config } });
  },

  flowInit: async (ctx, message) => {
    await ctx.gitService.flowInit(message.payload);
    ctx.postOperationComplete('flowInit');
    await ctx.refreshAll();
  },

  flowAction: async (ctx, message) => {
    const { flowType, action, name } = message.payload;
    if (action === 'start') {
      if (flowType === 'feature') await ctx.gitService.flowFeatureStart(name);
      else if (flowType === 'release') await ctx.gitService.flowReleaseStart(name);
      else if (flowType === 'hotfix') await ctx.gitService.flowHotfixStart(name);
      else throw new Error(`Unknown flow type: ${flowType}`);
    } else if (action === 'finish') {
      if (flowType === 'feature') await ctx.gitService.flowFeatureFinish(name);
      else if (flowType === 'release') await ctx.gitService.flowReleaseFinish(name);
      else if (flowType === 'hotfix') await ctx.gitService.flowHotfixFinish(name);
      else throw new Error(`Unknown flow type: ${flowType}`);
    } else {
      throw new Error(`Unknown flow action: ${action}`);
    }
    ctx.postOperationComplete(`flow-${action}`);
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
    await ctx.gitService.submoduleUpdate(true);
    ctx.postOperationComplete('submoduleUpdate');
  },

  // --- LFS ---
  getLfsFiles: async (ctx, message) => {
    if (message.payload?.recheckLocks) { ctx.gitService.resetLfsLocksBackoff(); }
    await ctx.postLfsData();
  },

  lfsLock: async (ctx, message) => {
    await ctx.gitService.lfsLock(message.payload.file);
    ctx.postOperationComplete('lfsLock');
    // Refresh LFS data
    await ctx.postLfsData();
  },

  lfsUnlock: async (ctx, message) => {
    await ctx.gitService.lfsUnlock(message.payload.file, message.payload.force);
    ctx.postOperationComplete('lfsUnlock');
    // Refresh LFS data
    await ctx.postLfsData();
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
