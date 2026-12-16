import * as vscode from 'vscode';
import { openRemoteInBrowser } from '../../utils/open-remote';
import { t } from '../../utils/l10n';
import type { MessageHandlers } from './context';
import { stashForRestore } from '../local-changes';
import { NoPushRemoteError } from '../../git/git-service';

/** Fetch, pull, push and remote management. */
export const remotesHandlers = {
  openRemoteInBrowser: async (ctx, message) => {
    await openRemoteInBrowser(ctx.gitService, message.payload.remote);
  },

  fetch: async (ctx, message) => {
    await ctx.gitService.fetch(message.payload.remote, { prune: message.payload.prune });
    ctx.postOperationComplete('fetch');
    vscode.window.showInformationMessage(t('fetched'));
    ctx.maybeWriteCommitGraph();
    await ctx.refreshAll();
  },

  pull: async (ctx, message) => {
    const stashed = message.payload.stash === true
      && await stashForRestore(ctx.gitService, 'Auto-stash before pull', false);
    try {
      await ctx.gitService.pull(message.payload.remote, message.payload.branch, { rebase: message.payload.rebase });
    } finally {
      if (stashed) {
        try {
          await ctx.gitService.stashPop(0);
        } catch {
          ctx.post({ type: 'error', payload: { message: t('stashPopAfterPullFailed') } });
        }
      }
    }
    ctx.postOperationComplete('pull');
    vscode.window.showInformationMessage(t('pulled'));
    ctx.maybeWriteCommitGraph();
    await ctx.refreshAll();
  },

  push: async (ctx, message) => {
    if (message.payload.commit) {
      // "Push up to here": only the commits up to this one leave.
      const result = await ctx.gitService.pushCommit(message.payload.commit, message.payload.remote, { force: message.payload.force });
      if (!result.pushed) throw new NoPushRemoteError(result.reason);
    } else if (!message.payload.remote && !message.payload.branch) {
      // The webview omits remote/branch when it detects an upstream.
      // Route through the branch-aware helper so a branch renamed since
      // the upstream was configured is published under its real name
      // (a bare `git push` is rejected by git in that case, #97).
      const result = await ctx.gitService.pushCurrentBranch({ force: message.payload.force });
      if (!result.pushed) throw new NoPushRemoteError(result.reason);
    } else {
      await ctx.gitService.push(message.payload.remote, message.payload.branch, { force: message.payload.force, setUpstream: message.payload.setUpstream });
    }
    ctx.postOperationComplete('push');
    vscode.window.showInformationMessage(t('pushed'));
    await ctx.refreshAll();
  },

  addRemote: async (ctx, message) => {
    await ctx.gitService.addRemote(message.payload.name, message.payload.url);
    ctx.postOperationComplete('addRemote');
    vscode.window.showInformationMessage(t('remoteAdded', message.payload.name));
    await ctx.refreshAll();
  },

  removeRemote: async (ctx, message) => {
    await ctx.gitService.removeRemote(message.payload.name);
    ctx.postOperationComplete('removeRemote');
    vscode.window.showInformationMessage(t('remoteRemoved', message.payload.name));
    await ctx.refreshAll();
  },

  setRemoteUrl: async (ctx, message) => {
    await ctx.gitService.setRemoteUrl(message.payload.name, message.payload.url);
    ctx.postOperationComplete('setRemoteUrl');
    vscode.window.showInformationMessage(t('remoteUrlChanged', message.payload.name));
    await ctx.refreshAll();
  },

  getDefaultBranch: async (ctx) => {
    const name = await ctx.gitService.defaultBranch();
    ctx.post({ type: 'defaultBranch', payload: { name } });
  },

  // --- Tag Push ---
  pushTag: async (ctx, message) => {
    if (message.payload.remote) {
      await ctx.gitService.pushTag(message.payload.name, message.payload.remote);
    } else {
      await ctx.gitService.pushTagToAllRemotes(message.payload.name);
    }
    ctx.postOperationComplete('pushTag');
  },

  pushAllTags: async (ctx, message) => {
    await ctx.gitService.pushAllTags(message.payload.remote);
    ctx.postOperationComplete('pushAllTags');
  },

  deleteRemoteTag: async (ctx, message) => {
    if (message.payload.remote) {
      await ctx.gitService.deleteRemoteTag(message.payload.name, message.payload.remote);
    } else {
      await ctx.gitService.deleteTagFromAllRemotes(message.payload.name);
    }
    ctx.postOperationComplete('deleteRemoteTag');
    await ctx.refreshAll();
  },
} satisfies MessageHandlers;
