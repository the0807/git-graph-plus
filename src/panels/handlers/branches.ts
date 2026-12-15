import * as vscode from 'vscode';
import { splitUpstreamRef } from '../../git/git-parser';
import { t } from '../../utils/l10n';
import type { MessageHandlers } from './context';

/** Branches, tags and the commit operations on them: checkout, merge, reset, cherry-pick, revert, amend. */
export const branchesHandlers = {
  getResetImpact: async (ctx, message) => {
    // Best effort: on failure the modal simply shows no warning.
    const impact = await ctx.gitService.resetImpact(message.payload.ref)
      .catch(() => ({ lost: 0, isAncestor: true }));
    ctx.post({ type: 'resetImpact', payload: { requestId: message.payload.requestId, ...impact } });
  },

  checkDirty: async (ctx, message) => {
    const dirty = await ctx.gitService.isDirty();
    ctx.post({ type: 'dirtyState', payload: { dirty, requestId: message.payload?.requestId } });
  },

  predictConflicts: async (ctx, message) => {
    const { ours, theirs, mode, mergeBase, requestId } = message.payload;
    await ctx.postConflictPrediction(requestId, () => mode === 'rebase'
      ? ctx.gitService.predictRebaseConflicts(ours, theirs)
      : ctx.gitService.predictConflicts(ours, theirs, mergeBase));
  },

  predictCherryPickConflicts: async (ctx, message) => {
    const { commits, requestId } = message.payload;
    await ctx.postConflictPrediction(requestId, () => ctx.gitService.predictCherryPickConflicts(commits));
  },

  checkout: async (ctx, message) => {
    // "Stash and checkout" sets the local changes aside and leaves them
    // in the stash — it must not pop them back, which would carry them
    // onto the target branch (identical to "keep changes and checkout").
    await ctx.setAsideLocalChanges(message.payload);
    await ctx.gitService.checkout(message.payload.ref, { force: message.payload.force, merge: message.payload.merge });
    if (message.payload.pullAfter) {
      await ctx.gitService.pull();
    }
    ctx.postOperationComplete('checkout');
    const checkedOutRef = await ctx.abbrev(message.payload.ref);
    vscode.window.showInformationMessage(t('checkedOut', checkedOutRef));
    if (message.payload.stash) {
      vscode.window.showInformationMessage(t('changesStashed'));
    }
    await ctx.refreshAll();
  },

  createBranch: async (ctx, message) => {
    if (message.payload.checkout) {
      // Same as checkout: stashing sets changes aside; do not pop them back.
      await ctx.setAsideLocalChanges(message.payload);
      await ctx.gitService.createAndCheckoutBranch(message.payload.name, message.payload.startPoint, { merge: message.payload.merge });
    } else {
      await ctx.gitService.createBranch(message.payload.name, message.payload.startPoint);
    }
    // Optional follow-up: publish the new branch to the default remote
    // with -u. Non-fatal — the branch already exists locally.
    if (message.payload.publish) {
      try {
        await ctx.gitService.publishBranch(message.payload.name);
      } catch (err) {
        ctx.post({ type: 'error', payload: { message: t('publishBranchFailed', message.payload.name, err instanceof Error ? err.message : String(err)) } });
      }
    }
    ctx.postOperationComplete('createBranch');
    vscode.window.showInformationMessage(
      message.payload.checkout
        ? t('branchCreatedAndCheckedOut', message.payload.name)
        : t('branchCreated', message.payload.name)
    );
    if (message.payload.checkout && message.payload.stash) {
      vscode.window.showInformationMessage(t('changesStashed'));
    }
    await ctx.refreshAll();
  },

  deleteBranch: async (ctx, message) => {
    // Remove linked worktree first (branch can't be deleted while in use by a worktree)
    if (message.payload.worktreePath) {
      await ctx.gitService.worktreeRemove(message.payload.worktreePath, true);
    }
    await ctx.gitService.deleteBranch(message.payload.name, message.payload.force);
    // Delete remote branch if requested
    if (message.payload.deleteRemote) {
      const branches = await ctx.gitService.branches();
      const localInfo = branches.find(b => !b.remote && b.name === message.payload.name);
      if (localInfo?.upstream) {
        const remoteNames = (await ctx.gitService.remotes()).map(r => r.name);
        const { remote, branch } = splitUpstreamRef(localInfo.upstream, remoteNames);
        await ctx.gitService.deleteRemoteBranch(branch, remote);
      } else {
        // Fallback: try origin
        try { await ctx.gitService.deleteRemoteBranch(message.payload.name); } catch { /* ignore */ }
      }
    }
    ctx.postOperationComplete('deleteBranch');
    vscode.window.showInformationMessage(t('branchDeleted', message.payload.name));
    await ctx.refreshAll();
  },

  deleteRemoteBranch: async (ctx, message) => {
    await ctx.gitService.deleteRemoteBranch(message.payload.name, message.payload.remote);
    ctx.postOperationComplete('deleteRemoteBranch');
    vscode.window.showInformationMessage(t('remoteBranchDeleted', message.payload.remote, message.payload.name));
    await ctx.refreshAll();
  },

  renameBranch: async (ctx, message) => {
    await ctx.gitService.renameBranch(message.payload.oldName, message.payload.newName);
    ctx.postOperationComplete('renameBranch');
    vscode.window.showInformationMessage(t('branchRenamed', message.payload.newName));
    await ctx.refreshAll();
  },

  setUpstream: async (ctx, message) => {
    await ctx.gitService.setUpstream(message.payload.branch, message.payload.remote, message.payload.remoteBranch, { createRemote: message.payload.createRemote });
    ctx.postOperationComplete('setUpstream');
    await ctx.refreshAll();
  },

  fastForward: async (ctx, message) => {
    if (message.payload.noCheckout) {
      // Update the (non-current) branch in place without switching to it.
      // Pure ref fast-forward — the working tree and current branch are
      // untouched, so no stash/clean dance is needed.
      await ctx.gitService.fastForwardRef(message.payload.local, message.payload.remote);
    } else {
      // Fast-forward is a sync (like pull, and git's `merge --autostash`):
      // stash so the working tree is clean for the ff-merge, then pop to
      // restore the changes — unlike a plain checkout, which sets them aside.
      await ctx.setAsideLocalChanges(message.payload, 'Auto-stash before fast-forward');
      try {
        await ctx.gitService.checkout(message.payload.local, {});
        await ctx.gitService.merge(message.payload.remote, { ffOnly: true });
      } finally {
        if (message.payload.stash) {
          try {
            await ctx.gitService.stashPop(0);
          } catch {
            ctx.post({ type: 'error', payload: { message: t('stashPopAfterFastForwardFailed') } });
          }
        }
      }
    }
    ctx.postOperationComplete('checkout');
    vscode.window.showInformationMessage(t('fastForwarded', message.payload.local, message.payload.remote));
    await ctx.refreshAll();
  },

  merge: async (ctx, message) => {
    await ctx.gitService.merge(message.payload.branch, { noFf: message.payload.noFf, ffOnly: message.payload.ffOnly, squash: message.payload.squash });
    // Optional follow-ups. A merge creates a new commit (no history
    // rewrite) so the push needs no force. Both follow-ups are non-fatal:
    // the merge already succeeded, so surface failures separately.
    if (message.payload.deleteSource) {
      try {
        await ctx.gitService.deleteBranch(message.payload.branch);
      } catch (err) {
        ctx.post({ type: 'error', payload: { message: t('deleteSourceAfterMergeFailed', message.payload.branch, err instanceof Error ? err.message : String(err)) } });
      }
    }
    let pushFailed = false;
    if (message.payload.pushAfter) {
      try {
        await ctx.gitService.pushCurrentBranch();
      } catch (err) {
        pushFailed = true;
        ctx.post({ type: 'error', payload: { message: t('pushAfterMergeFailed', err instanceof Error ? err.message : String(err)) } });
      }
    }
    ctx.postOperationComplete('merge');
    if (message.payload.pushAfter && !pushFailed) {
      vscode.window.showInformationMessage(t('mergedAndPushed', message.payload.branch));
    } else {
      vscode.window.showInformationMessage(t('merged', message.payload.branch));
    }
    await ctx.refreshAll();
  },

  abortMerge: async (ctx) => {
    await ctx.gitService.abortMerge();
    ctx.postOperationComplete('abortMerge');
    await ctx.refreshAll();
  },

  amendCommit: async (ctx, message) => {
    await ctx.gitService.amendCommit(message.payload);
    // Optional follow-up: amend rewrites HEAD, so the push force-pushes
    // with --force-with-lease. Non-fatal — the amend already succeeded.
    let amendPushFailed = false;
    if (message.payload.pushAfter) {
      try {
        await ctx.gitService.pushCurrentBranch({ force: 'with-lease' });
      } catch (err) {
        amendPushFailed = true;
        ctx.post({ type: 'error', payload: { message: t('pushAfterAmendFailed', err instanceof Error ? err.message : String(err)) } });
      }
    }
    ctx.postOperationComplete('amendCommit');
    if (message.payload.pushAfter && !amendPushFailed) {
      vscode.window.showInformationMessage(t('commitAmendedAndPushed'));
    } else {
      vscode.window.showInformationMessage(t('commitAmended'));
    }
    await ctx.refreshAll();
  },

  reset: async (ctx, message) => {
    await ctx.gitService.reset(message.payload.ref, message.payload.mode);
    ctx.postOperationComplete('reset');
    vscode.window.showInformationMessage(t('resetComplete', await ctx.abbrev(message.payload.ref)));
    await ctx.refreshAll();
  },

  cherryPick: async (ctx, message) => {
    // `commits` (oldest→newest) carries a multi-commit selection; fall back
    // to the single `commit` for the original single-commit flow.
    const picks = message.payload.commits ?? [message.payload.commit];
    await ctx.gitService.cherryPick(picks, { noCommit: message.payload.noCommit });
    // Optional follow-up push (only meaningful when a commit was created).
    // A cherry-pick adds a new commit, so the push needs no force.
    let cherryPushFailed = false;
    if (message.payload.pushAfter && !message.payload.noCommit) {
      try {
        await ctx.gitService.pushCurrentBranch();
      } catch (err) {
        cherryPushFailed = true;
        ctx.post({ type: 'error', payload: { message: t('pushAfterCherryPickFailed', err instanceof Error ? err.message : String(err)) } });
      }
    }
    ctx.postOperationComplete('cherryPick');
    const cherryLabel = picks.length > 1
      ? t('nCommits', String(picks.length))
      : await ctx.abbrev(picks[0]);
    if (message.payload.pushAfter && !message.payload.noCommit && !cherryPushFailed) {
      vscode.window.showInformationMessage(t('cherryPickedAndPushed', cherryLabel));
    } else {
      vscode.window.showInformationMessage(t('cherryPicked', cherryLabel));
    }
    await ctx.refreshAll();
  },

  revert: async (ctx, message) => {
    await ctx.gitService.revert(message.payload.commit, { noCommit: message.payload.noCommit });
    // Optional follow-up push (only meaningful when a commit was created).
    // A revert adds a new commit, so the push needs no force.
    let revertPushFailed = false;
    if (message.payload.pushAfter && !message.payload.noCommit) {
      try {
        await ctx.gitService.pushCurrentBranch();
      } catch (err) {
        revertPushFailed = true;
        ctx.post({ type: 'error', payload: { message: t('pushAfterRevertFailed', err instanceof Error ? err.message : String(err)) } });
      }
    }
    ctx.postOperationComplete('revert');
    if (message.payload.pushAfter && !message.payload.noCommit && !revertPushFailed) {
      vscode.window.showInformationMessage(t('revertedAndPushed', await ctx.abbrev(message.payload.commit)));
    } else {
      vscode.window.showInformationMessage(t('reverted', await ctx.abbrev(message.payload.commit)));
    }
    await ctx.refreshAll();
  },

  commitFixup: async (ctx, message) => {
    await ctx.gitService.commitFixup(message.payload.commit);
    ctx.postOperationComplete('commitFixup');
    vscode.window.showInformationMessage(t('committedFixup', await ctx.abbrev(message.payload.commit)));
    await ctx.refreshAll();
  },

  commitSquash: async (ctx, message) => {
    await ctx.gitService.commitSquash(message.payload.commit);
    ctx.postOperationComplete('commitSquash');
    vscode.window.showInformationMessage(t('committedSquash', await ctx.abbrev(message.payload.commit)));
    await ctx.refreshAll();
  },

  commitAmendFixup: async (ctx, message) => {
    await ctx.gitService.commitAmendFixup(message.payload.commit, message.payload.message);
    ctx.postOperationComplete('commitAmendFixup');
    vscode.window.showInformationMessage(t('committedAmendFixup', await ctx.abbrev(message.payload.commit)));
    await ctx.refreshAll();
  },

  createTag: async (ctx, message) => {
    await ctx.gitService.createTag(message.payload.name, message.payload.ref, message.payload.message);
    ctx.postOperationComplete('createTag');
    vscode.window.showInformationMessage(t('tagCreated', message.payload.name));
    await ctx.refreshAll();
  },

  deleteTag: async (ctx, message) => {
    await ctx.gitService.deleteTag(message.payload.name);
    ctx.postOperationComplete('deleteTag');
    vscode.window.showInformationMessage(t('tagDeleted', message.payload.name));
    await ctx.refreshAll();
  },
} satisfies MessageHandlers;
