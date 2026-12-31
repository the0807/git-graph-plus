import * as vscode from 'vscode';
import { findCurrentBranch } from '../../git/branch-kind';
import { deleteRemoteBranchTarget } from '../../git/upstream-ref';
import { errorMessageOf } from '../../utils/error-message';
import { runInBackground } from '../../utils/background';
import { logWarning } from '../../utils/log';
import { t } from '../../utils/l10n';
import { fastForwardInWorktree } from './in-worktree';
import { announceRef } from './announce';
import type { MessageHandlers, PanelContext } from './context';
import { announceWithPush, pushAfter } from './push-after';
import { pushNewTag } from './tag-remotes';
import { checkoutOptionsFor, checkoutWithLocalChanges, setAsideLocalChanges, stashIfDirty } from '../local-changes';
import { panelStorage } from '../panel-storage';
import { assertPushed } from '../../git/git-push';
import { headRef, REMOTES_PREFIX, shortRefName } from '../../git/ref-names';

/** Branches, tags and the commit operations on them: checkout, merge, reset, cherry-pick, revert, amend. */
export const branchesHandlers = {
  getResetImpact: async (ctx, message) => {
    // Best effort: on failure the modal simply shows no warning.
    const impact = await ctx.gitService.resetImpact(message.payload.ref).catch((err: unknown) => {
      logWarning('reading the reset impact failed', err);
      return { lost: 0, isAncestor: true };
    });
    ctx.post({ type: 'resetImpact', payload: { requestId: message.payload.requestId, ...impact } });
  },

  getCommitRange: async (ctx, message) => {
    // Best effort: on failure the modal lists nothing, and must not read the
    // empty list as "nothing to merge/push".
    const result = await ctx.gitService.commitRange(message.payload.range, { after: message.payload.after }).catch((err: unknown) => {
      logWarning('reading the commit range failed', err);
      return { commits: [], total: 0, failed: true };
    });
    ctx.post({ type: 'commitRangeData', payload: { requestId: message.payload.requestId, ...result } });
  },

  getMergeMessage: async (ctx, message) => {
    const { source, mode, requestId } = message.payload;
    // Best effort: on failure the merge commits with git's own message.
    const reading = mode === 'squash' ? ctx.gitService.squashMergeMessage(source) : ctx.gitService.noFfMergeMessage(source);
    const msg = await reading.catch((err: unknown) => {
      logWarning('reading the merge message failed', err);
      return '';
    });
    ctx.post({ type: 'mergeMessageData', payload: { requestId, message: msg } });
  },

  checkDirty: async (ctx, message) => {
    const dirty = await ctx.gitService.isDirty();
    ctx.post({ type: 'dirtyState', payload: { dirty, requestId: message.payload?.requestId } });
  },

  predictConflicts: async (ctx, message) => {
    const { ours, theirs, mode, mergeBase, requestId } = message.payload;
    await ctx.predictions.answer(requestId, signal => mode === 'rebase'
      ? ctx.gitService.predictRebaseConflicts(ours, theirs, { signal })
      : ctx.gitService.predictConflicts(ours, theirs, mergeBase));
  },

  predictCherryPickConflicts: async (ctx, message) => {
    const { commits, requestId } = message.payload;
    await ctx.predictions.answer(requestId, signal => ctx.gitService.predictCherryPickConflicts(commits, { signal }));
  },

  cancelConflictPrediction: (ctx, message) => {
    ctx.predictions.cancel(message.payload.requestId);
  },

  checkout: async (ctx, message) => {
    const { repoToken } = ctx;
    // "Stash and checkout" sets the local changes aside and leaves them
    // in the stash — it must not pop them back, which would carry them
    // onto the target branch (identical to "keep changes and checkout").
    await checkoutWithLocalChanges(ctx.gitService, message.payload.localChanges,
      () => ctx.gitService.checkout(message.payload.ref, checkoutOptionsFor(message.payload.localChanges)));
    if (message.payload.pullAfter) {
      await ctx.gitService.pull();
    }
    ctx.postOperationComplete('checkout');
    // A pull may have brought commits, and the graph may be another repository's by now.
    if (!message.payload.pullAfter && repoToken === ctx.repoToken) ctx.graph.showCheckout(message.payload.ref);
    announceRef(ctx, message.payload.ref, name => {
      void vscode.window.showInformationMessage(t('checkedOut', name));
      if (message.payload.localChanges === 'stash') {
        void vscode.window.showInformationMessage(t('changesStashed'));
      }
    });
    await ctx.refreshAll();
  },

  createBranch: async (ctx, message) => {
    if (message.payload.checkout) {
      // Same as checkout: stashing sets changes aside; do not pop them back.
      await checkoutWithLocalChanges(ctx.gitService, message.payload.localChanges,
        () => ctx.gitService.createAndCheckoutBranch(message.payload.name, message.payload.startPoint, checkoutOptionsFor(message.payload.localChanges)));
    } else {
      await ctx.gitService.createBranch(message.payload.name, message.payload.startPoint);
    }
    // Optional follow-up: publish the new branch with -u, to the remote
    // picked or the default one. Non-fatal — the branch already exists locally.
    if (message.payload.publish) {
      try {
        assertPushed(await ctx.gitService.publishBranch(message.payload.name, message.payload.publishRemote));
        ctx.onPushed([headRef(message.payload.name)]);
      } catch (err) {
        ctx.post({ type: 'error', payload: { message: t('publishBranchFailed', message.payload.name, errorMessageOf(err)) } });
      }
    }
    ctx.postOperationComplete('createBranch');
    void vscode.window.showInformationMessage(
      message.payload.checkout
        ? t('branchCreatedAndCheckedOut', message.payload.name)
        : t('branchCreated', message.payload.name)
    );
    if (message.payload.checkout && message.payload.localChanges === 'stash') {
      void vscode.window.showInformationMessage(t('changesStashed'));
    }
    await ctx.refreshAll();
  },

  deleteBranch: async (ctx, message) => {
    // Remove linked worktree first (branch can't be deleted while in use by a worktree)
    if (message.payload.worktreePath) {
      const worktreePath = ctx.assertSafeArgPath(message.payload.worktreePath, 'deleteBranch');
      // git would keep an unmerged branch only once the worktree, and the
      // uncommitted changes in it, are gone.
      if (!message.payload.force) await ctx.gitService.assertBranchMerged(message.payload.name);
      await ctx.gitService.worktreeRemove(worktreePath, true);
    }
    // Resolve the remote branch before the local branch (and its upstream
    // config) is gone: looked up afterwards it would never be found.
    const target = message.payload.deleteRemote
      ? await Promise.all([ctx.gitService.branches(), ctx.gitService.remotes()])
        .then(([branches, remotes]) => deleteRemoteBranchTarget(message.payload.name, branches, remotes.map(r => r.name)))
      : null;
    await ctx.gitService.deleteBranch(message.payload.name, message.payload.force);
    // Non-fatal: the local branch is already gone, so report the remote
    // failure separately instead of failing the whole delete.
    if (target) {
      try {
        await ctx.gitService.deleteRemoteBranch(target.branch, target.remote);
      } catch (err) {
        ctx.post({ type: 'error', payload: { message: t('deleteRemoteAfterDeleteFailed', message.payload.name, errorMessageOf(err)) } });
      }
    }
    ctx.postOperationComplete('deleteBranch');
    void vscode.window.showInformationMessage(t('branchDeleted', message.payload.name));
    await ctx.refreshAll();
  },

  getBranchCleanup: async (ctx, message) => {
    const cleanup = await ctx.gitService.branchCleanup().catch((err: unknown) => {
      logWarning('listing the branches to clean up failed', err);
      return null; // the modal says it couldn't read them
    });
    ctx.post({ type: 'branchCleanupData', payload: { requestId: message.payload.requestId, cleanup } });
  },

  deleteBranches: async (ctx, message) => {
    const { deleted, kept } = await ctx.gitService.deleteBranches(message.payload.branches);
    ctx.postOperationComplete('deleteBranches');
    if (deleted.length > 0) void vscode.window.showInformationMessage(t('branchesDeleted', deleted.length));
    if (kept.length > 0) ctx.post({ type: 'error', payload: { message: t('branchesNotDeleted', kept.join(', ')) } });
    await ctx.refreshAll();
  },

  deleteRemoteBranch: async (ctx, message) => {
    await ctx.gitService.deleteRemoteBranch(message.payload.name, message.payload.remote);
    ctx.postOperationComplete('deleteRemoteBranch');
    void vscode.window.showInformationMessage(t('remoteBranchDeleted', message.payload.remote, message.payload.name));
    await ctx.refreshAll();
  },

  renameBranch: async (ctx, message) => {
    const { oldName, newName } = message.payload;
    await ctx.gitService.renameBranch(oldName, newName);
    runInBackground(panelStorage.renamePinnedBranch(ctx.repoPath, headRef(oldName), headRef(newName)), 'saving the pinned branches');
    ctx.postOperationComplete('renameBranch');
    void vscode.window.showInformationMessage(t('branchRenamed', newName));
    await ctx.refreshAll();
  },

  setUpstream: async (ctx, message) => {
    await ctx.gitService.setUpstream(message.payload.branch, message.payload.remote, message.payload.remoteBranch, { createRemote: message.payload.createRemote });
    ctx.postOperationComplete('setUpstream');
    await ctx.refreshAll();
  },

  fastForward: async (ctx, message) => {
    // The full ref: a local branch named like the upstream (`origin/main`)
    // would otherwise be read in its place.
    const upstream = REMOTES_PREFIX + message.payload.remote;
    if (message.payload.noCheckout) {
      // Update the (non-current) branch in place without switching to it.
      // Pure ref fast-forward — the working tree and current branch are
      // untouched, so the local changes need no handling. One that another
      // worktree has checked out is moved there, along with its files.
      const { local } = message.payload;
      const place = await ctx.worktreeChanges.placeOf(local);
      if (place) await fastForwardInWorktree(local, place, git => git.merge(upstream, { ffOnly: true }));
      else await ctx.gitService.fastForwardRef(local, upstream);
    } else {
      // Fast-forward is a sync (like pull, and git's `merge --autostash`):
      // stash so the working tree is clean for the ff-merge, then pop to
      // restore the changes — unlike a plain checkout, which sets them aside.
      const stashed = message.payload.localChanges === 'stash'
        ? await stashIfDirty(ctx.gitService, 'Auto-stash before fast-forward', { includeUntracked: true })
        : null;
      if (message.payload.localChanges !== 'stash') await setAsideLocalChanges(ctx.gitService, message.payload.localChanges);
      // Where the stashed changes were made: a failed fast-forward goes back
      // there before popping them, instead of leaving them on the other branch.
      const origin = stashed ? await checkedOutRef(ctx) : null;
      try {
        await ctx.gitService.checkout(message.payload.local, checkoutOptionsFor(message.payload.localChanges === 'stash' ? undefined : message.payload.localChanges));
        try {
          await ctx.gitService.merge(upstream, { ffOnly: true });
        } catch (err) {
          if (origin) {
            await ctx.gitService.checkout(origin).catch((backErr: unknown) => {
              logWarning('returning to the branch before a failed fast-forward failed', backErr);
            });
          }
          throw err;
        }
      } finally {
        if (stashed) {
          try {
            await ctx.gitService.stashPop(stashed);
          } catch {
            ctx.post({ type: 'error', payload: { message: t('stashPopAfterFastForwardFailed') } });
          }
        }
      }
    }
    ctx.postOperationComplete('checkout');
    void vscode.window.showInformationMessage(t('fastForwarded', message.payload.local, message.payload.remote));
    await ctx.refreshAll();
  },

  merge: async (ctx, message) => {
    const outcome = await ctx.gitService.merge(message.payload.branch, { noFf: message.payload.noFf, squash: message.payload.squash, message: message.payload.message });
    const name = shortRefName(message.payload.branch);
    // Optional follow-ups. A merge creates a new commit (no history
    // rewrite) so the push needs no force. Both follow-ups are non-fatal:
    // the merge already succeeded, so surface failures separately.
    if (message.payload.deleteSource) {
      try {
        // git doesn't record a squash merge as a merge, so `branch -d` would
        // refuse the branch whose changes were just squashed in.
        await ctx.gitService.deleteBranch(name, message.payload.squash);
      } catch (err) {
        ctx.post({ type: 'error', payload: { message: t('deleteSourceAfterMergeFailed', name, errorMessageOf(err)) } });
      }
    }
    if (outcome === 'up-to-date') {
      // Nothing came in, so there is nothing new to push either.
      ctx.postOperationComplete('merge');
      void vscode.window.showInformationMessage(t('mergeUpToDate', name));
      await ctx.refreshAll();
      return;
    }
    const pushOutcome = message.payload.pushAfter ? await pushAfter(ctx, 'pushAfterMergeFailed') : null;
    ctx.postOperationComplete('merge');
    announceWithPush(pushOutcome, {
      done: t('merged', name),
      pushed: t('mergedAndPushed', name),
    });
    await ctx.refreshAll('full', { showHead: 'tint' });
  },

  amendCommit: async (ctx, message) => {
    await ctx.gitService.amendCommit(message.payload);
    // Optional follow-up: amend rewrites HEAD, so the push force-pushes
    // with --force-with-lease. Non-fatal — the amend already succeeded.
    const pushOutcome = message.payload.pushAfter ? await pushAfter(ctx, 'pushAfterAmendFailed', 'with-lease') : null;
    ctx.postOperationComplete('amendCommit');
    announceWithPush(pushOutcome, { done: t('commitAmended'), pushed: t('commitAmendedAndPushed') });
    await ctx.refreshAll('full', { showHead: 'tint' });
  },

  reset: async (ctx, message) => {
    await ctx.gitService.reset(message.payload.ref, message.payload.mode);
    ctx.postOperationComplete('reset');
    announceRef(ctx, message.payload.ref, name => { void vscode.window.showInformationMessage(t('resetComplete', name)); });
    await ctx.refreshAll('full', { showHead: 'scroll' });
  },

  getUndoPlan: async (ctx, message) => {
    const plan = await ctx.gitService.undoPlan().catch((err: unknown) => {
      logWarning('reading the last action failed', err);
      return null; // the modal says it couldn't read it
    });
    ctx.post({ type: 'undoPlanData', payload: { requestId: message.payload.requestId, plan } });
  },

  undo: async (ctx, message) => {
    await ctx.gitService.undo(message.payload.plan);
    ctx.postOperationComplete('undo');
    void vscode.window.showInformationMessage(t('undone'));
    await ctx.refreshAll('full', { showHead: 'scroll' });
  },

  cherryPick: async (ctx, message) => {
    // `commits` (oldest→newest) carries a multi-commit selection; fall back
    // to the single `commit` for the original single-commit flow.
    const picks = message.payload.commits ?? [message.payload.commit];
    await ctx.gitService.cherryPick(picks, { noCommit: message.payload.noCommit });
    // Optional follow-up push (only meaningful when a commit was created).
    // A cherry-pick adds a new commit, so the push needs no force.
    const pushOutcome = message.payload.pushAfter && !message.payload.noCommit
      ? await pushAfter(ctx, 'pushAfterCherryPickFailed')
      : null;
    ctx.postOperationComplete('cherryPick');
    const announce = (picked: string) => announceWithPush(pushOutcome, { done: t('cherryPicked', picked), pushed: t('cherryPickedAndPushed', picked) });
    if (picks.length > 1) announce(t('nCommits', String(picks.length)));
    else announceRef(ctx, picks[0], announce);
    await ctx.refreshAll('full', message.payload.noCommit ? {} : { showHead: 'tint' });
  },

  revert: async (ctx, message) => {
    await ctx.gitService.revert(message.payload.commit, { noCommit: message.payload.noCommit });
    // Optional follow-up push (only meaningful when a commit was created).
    // A revert adds a new commit, so the push needs no force.
    const pushOutcome = message.payload.pushAfter && !message.payload.noCommit
      ? await pushAfter(ctx, 'pushAfterRevertFailed')
      : null;
    ctx.postOperationComplete('revert');
    announceRef(ctx, message.payload.commit, name => announceWithPush(pushOutcome, { done: t('reverted', name), pushed: t('revertedAndPushed', name) }));
    await ctx.refreshAll('full', message.payload.noCommit ? {} : { showHead: 'tint' });
  },

  commitFixup: async (ctx, message) => {
    await ctx.gitService.commitFixup(message.payload.commit);
    ctx.postOperationComplete('commitFixup');
    announceRef(ctx, message.payload.commit, name => { void vscode.window.showInformationMessage(t('committedFixup', name)); });
    await ctx.refreshAll('full', { showHead: 'tint' });
  },

  commitSquash: async (ctx, message) => {
    await ctx.gitService.commitSquash(message.payload.commit);
    ctx.postOperationComplete('commitSquash');
    announceRef(ctx, message.payload.commit, name => { void vscode.window.showInformationMessage(t('committedSquash', name)); });
    await ctx.refreshAll('full', { showHead: 'tint' });
  },

  commitAmendFixup: async (ctx, message) => {
    await ctx.gitService.commitAmendFixup(message.payload.commit, message.payload.message);
    ctx.postOperationComplete('commitAmendFixup');
    announceRef(ctx, message.payload.commit, name => { void vscode.window.showInformationMessage(t('committedAmendFixup', name)); });
    await ctx.refreshAll('full', { showHead: 'tint' });
  },

  createTag: async (ctx, message) => {
    const { name } = message.payload;
    await ctx.gitService.createTag(name, message.payload.ref, message.payload.message);
    // Optional follow-up, run here so it starts only once the tag exists (two
    // messages would run concurrently). Non-fatal: the tag is already created.
    const { push } = message.payload;
    const pushed = push ? await pushNewTag(ctx, name, push) : false;
    ctx.postOperationComplete('createTag');
    void vscode.window.showInformationMessage(t('tagCreated', name));
    if (pushed) void vscode.window.showInformationMessage(t('tagPushed', name));
    await ctx.refreshAll();
  },

  deleteTag: async (ctx, message) => {
    await ctx.gitService.deleteTag(message.payload.name);
    // After the local delete, and only when it worked; non-fatal as for a
    // branch: the local tag is already gone.
    if (message.payload.deleteRemote) {
      try {
        const { remote } = message.payload.deleteRemote;
        // The tag may never have been pushed there: then there is nothing to report.
        if (remote) await ctx.gitService.deleteRemoteTag(message.payload.name, remote, { missingOk: true });
        else await ctx.gitService.deleteTagFromAllRemotes(message.payload.name);
      } catch (err) {
        ctx.post({ type: 'error', payload: { message: t('deleteRemoteTagAfterDeleteFailed', message.payload.name, errorMessageOf(err)) } });
      }
    }
    ctx.postOperationComplete('deleteTag');
    if (message.payload.deleteRemote) ctx.remoteTags.expectChange();
    void vscode.window.showInformationMessage(t('tagDeleted', message.payload.name));
    await ctx.refreshAll();
  },
} satisfies MessageHandlers;

/** The branch checked out now, or HEAD's hash when it is detached. */
async function checkedOutRef(ctx: PanelContext): Promise<string> {
  const current = findCurrentBranch(await ctx.gitService.branches());
  return current?.name ?? (await ctx.gitService.head()).hash;
}
