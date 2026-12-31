import * as vscode from 'vscode';
import { errorMessageOf } from '../../utils/error-message';
import { openPullRequestPage, openRemoteInBrowser } from '../../utils/open-remote';
import { t } from '../../utils/l10n';
import { logWarning } from '../../utils/log';
import type { MessageHandlers } from './context';
import { pushCommitsOfTag, pushTagTo } from './tag-remotes';
import { assertPushed } from '../../git/git-push';
import { headRef } from '../../git/ref-names';
import { RefusedError } from '../../git/git-service';
import { fastForwardInWorktree } from './in-worktree';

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
    ctx.remoteTags.expectChange();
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

  checkTagPush: async (ctx, message) => {
    const { requestId, commit, remotes } = message.payload;
    const check = await ctx.gitService.tagPushCheck(commit, remotes).catch((err: unknown) => {
      logWarning('looking whether the remotes have a commit failed', err);
      return { missingOn: [], branches: [] }; // it only adds a warning to the modal
    });
    ctx.post({ type: 'tagPushCheck', payload: { requestId, ...check } });
  },

  pull: async (ctx, message) => {
    const { payload } = message;
    if (payload.worktreeBranch !== undefined) {
      const branch = payload.worktreeBranch;
      const place = await ctx.worktreeChanges.placeOf(branch);
      if (!place) throw new RefusedError('worktree-gone', branch);
      await fastForwardInWorktree(branch, place, git => ctx.gitService.usingNetwork(
        () => git.pull(undefined, undefined, { rebase: false, autostash: false, ffOnly: true })));
    } else {
      await ctx.gitService.pull(payload.remote, payload.branch, { rebase: payload.rebase, autostash: payload.stash });
    }
    ctx.postOperationComplete('pull');
    void vscode.window.showInformationMessage(payload.worktreeBranch === undefined ? t('pulled') : t('pulledInWorktree', payload.worktreeBranch));
    ctx.maybeWriteCommitGraph();
    ctx.remoteTags.expectChange();
    await ctx.refreshAll();
  },

  push: async (ctx, message) => {
    const { commit, branch, remote, force, setUpstream } = message.payload;
    if (commit) {
      // "Push up to here": only the commits up to this one leave.
      assertPushed(await ctx.gitService.pushCommit(commit, remote, { force, branch }));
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
    const { name, ...push } = message.payload;
    await pushCommitsOfTag(ctx, name, push);
    await pushTagTo(ctx, name, push);
    ctx.postOperationComplete('pushTag');
    void vscode.window.showInformationMessage(t('tagPushed', name));
    // The branch on the remote moved too.
    if ('commitsFirst' in push) await ctx.refreshAll();
    else ctx.remoteTags.lookNow();
  },

  pushAllTags: async (ctx, message) => {
    await ctx.gitService.pushAllTags(message.payload.remote);
    ctx.onPushed([]);
    ctx.postOperationComplete('pushAllTags');
    void vscode.window.showInformationMessage(t('allTagsPushed'));
    ctx.remoteTags.lookNow();
  },

  deleteRemoteTag: async (ctx, message) => {
    if (message.payload.remote) {
      await ctx.gitService.deleteRemoteTag(message.payload.name, message.payload.remote);
    } else {
      await ctx.gitService.deleteTagFromAllRemotes(message.payload.name);
    }
    ctx.postOperationComplete('deleteRemoteTag');
    ctx.remoteTags.expectChange();
    await ctx.refreshAll();
  },
} satisfies MessageHandlers;
