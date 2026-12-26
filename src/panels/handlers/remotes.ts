import * as vscode from 'vscode';
import { errorMessageOf } from '../../utils/error-message';
import { openPullRequestPage, openRemoteInBrowser } from '../../utils/open-remote';
import { t } from '../../utils/l10n';
import { logWarning } from '../../utils/log';
import type { MessageHandlers } from './context';
import { assertPushed } from '../../git/git-push';
import { headRef, tagRef } from '../../git/ref-names';

/** Fetch, pull, push and remote management. */
export const remotesHandlers = {
  openRemoteInBrowser: async (ctx, message) => {
    await openRemoteInBrowser(ctx.gitService, message.payload.remote);
  },

  createPullRequest: async (ctx, message) => {
    await openPullRequestPage(ctx.gitService, message.payload.branch, message.payload.remote);
  },

  fetch: async (ctx, message) => {
    const { remote, prune, replaceTags, tagsChecked } = message.payload;
    if (replaceTags?.length) await ctx.gitService.replaceTags(replaceTags);
    const { keptTags } = await ctx.gitService.fetch(remote, { prune });
    ctx.postOperationComplete('fetch');
    void vscode.window.showInformationMessage(keptTags.length > 0 && !tagsChecked ? t('fetchedTagsKept', keptTags.length) : t('fetched'));
    ctx.maybeWriteCommitGraph();
    await ctx.refreshAll();
  },

  getTagClashes: async (ctx, message) => {
    const { requestId, remote } = message.payload;
    const clashes = await ctx.gitService.tagClashes(remote).catch((err: unknown) => {
      logWarning('looking for tags that differ from the remote failed', err);
      return null; // the webview says it couldn't check, and fetches all the same
    });
    ctx.post({ type: 'tagClashes', payload: { requestId, clashes } });
  },

  pull: async (ctx, message) => {
    await ctx.gitService.pull(message.payload.remote, message.payload.branch, { rebase: message.payload.rebase, autostash: message.payload.stash });
    ctx.postOperationComplete('pull');
    void vscode.window.showInformationMessage(t('pulled'));
    ctx.maybeWriteCommitGraph();
    await ctx.refreshAll();
  },

  push: async (ctx, message) => {
    const { commit, branch, remote, force, setUpstream } = message.payload;
    if (commit) {
      // "Push up to here": only the commits up to this one leave.
      assertPushed(await ctx.gitService.pushCommit(commit, remote, { force }));
    } else if (!remote && branch) {
      assertPushed(await ctx.gitService.pushBranch(branch, { force }));
    } else if (!remote) {
      // The webview omits remote/branch when it detects an upstream.
      // Route through the branch-aware helper so a branch renamed since
      // the upstream was configured is published under its real name
      // (a bare `git push` is rejected by git in that case, #97).
      assertPushed(await ctx.gitService.pushCurrentBranch({ force }));
    } else {
      await ctx.gitService.push(remote, branch, { force, setUpstream });
    }
    ctx.onPushed([commit ?? (branch ? headRef(branch) : 'HEAD')]);
    // `git push -u` sets no upstream for a commit. The push is done, so a
    // failure here is only told.
    if (commit && setUpstream && remote && branch) {
      try {
        await ctx.gitService.setUpstream(branch, remote, branch);
      } catch (err) {
        ctx.post({ type: 'error', payload: { message: t('setUpstreamAfterPushFailed', errorMessageOf(err)) } });
      }
    }
    // The tags go only after the branch did: a failed push stops here. A
    // failure of this follow-up is non-fatal, as the branch is pushed.
    let tagsPushed = false;
    if (message.payload.allTagsTo) {
      try {
        await ctx.gitService.pushAllTags(message.payload.allTagsTo);
        tagsPushed = true;
        ctx.onPushed([]);
      } catch (err) {
        ctx.post({ type: 'error', payload: { message: t('pushTagsAfterPushFailed', errorMessageOf(err)) } });
      }
    }
    ctx.postOperationComplete('push');
    void vscode.window.showInformationMessage(t('pushed'));
    if (tagsPushed) void vscode.window.showInformationMessage(t('allTagsPushed'));
    await ctx.refreshAll();
  },

  addRemote: async (ctx, message) => {
    await ctx.gitService.addRemote(message.payload.name, message.payload.url);
    ctx.postOperationComplete('addRemote');
    void vscode.window.showInformationMessage(t('remoteAdded', message.payload.name));
    await ctx.refreshAll();
  },

  removeRemote: async (ctx, message) => {
    await ctx.gitService.removeRemote(message.payload.name);
    ctx.postOperationComplete('removeRemote');
    void vscode.window.showInformationMessage(t('remoteRemoved', message.payload.name));
    await ctx.refreshAll();
  },

  setRemoteUrl: async (ctx, message) => {
    await ctx.gitService.setRemoteUrl(message.payload.name, message.payload.url);
    ctx.postOperationComplete('setRemoteUrl');
    void vscode.window.showInformationMessage(t('remoteUrlChanged', message.payload.name));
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
    ctx.onPushed([tagRef(message.payload.name)]);
    ctx.postOperationComplete('pushTag');
    void vscode.window.showInformationMessage(t('tagPushed', message.payload.name));
  },

  pushAllTags: async (ctx, message) => {
    await ctx.gitService.pushAllTags(message.payload.remote);
    ctx.onPushed([]);
    ctx.postOperationComplete('pushAllTags');
    void vscode.window.showInformationMessage(t('allTagsPushed'));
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
