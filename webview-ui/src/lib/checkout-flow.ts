import { branchStore } from './stores/branches.svelte';
import { checkoutProgress } from './stores/checkout-progress.svelte';
import { commitStore } from './stores/commits.svelte';
import { modalStore } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';
import { requestDirtyState } from './utils/dirty-check';
import type { DirtyPayload } from './utils/dirty-payload';
import { getVsCodeApi, type WebviewMessage } from './vscode-api';
import type { Ref } from './types';
import { tagRef } from '../../../src/git/ref-names';
import { tildePath } from '../../../src/utils/path';

/**
 * Checkout flows started from the graph (row/badge double-click, menus) and
 * continued from its modals (checkout commit, fast-forward). A dirty working
 * tree asks how to handle local changes first; with no dirty-state reply (host
 * busy or panel closing) nothing is checked out, since checking out blind
 * could lose changes.
 */

/** Have the host check out `payload.ref`; its badge says so if that takes a while. */
export function postCheckout(payload: Extract<WebviewMessage, { type: 'checkout' }>['payload']): void {
  checkoutProgress.start(payload.ref);
  getVsCodeApi().postMessage({ type: 'checkout', payload });
}

/** Check out `hash` itself (detached HEAD), even when branches point at it. */
export function checkoutDetached(hash: string): void {
  requestDirtyState().then(dirty => {
    if (dirty) modalStore.openCheckoutCommit(hash, true);
    else postCheckout({ ref: hash, pullAfter: false });
  }).catch(() => { /* no reply: do nothing rather than check out blind */ });
}

/** Say that other worktrees have the local branches `refs`, and offer to open
 *  one. Returns false, and does nothing, if none has. */
function showWorktreesOf(refs: readonly string[]): boolean {
  const branches = refs.flatMap(ref => {
    const wt = branchStore.otherWorktreeOf(ref);
    return wt ? [{ ref, path: wt.path, displayPath: tildePath(wt.path, uiStore.homeDir), isMain: wt.isMain }] : [];
  });
  if (branches.length > 0) modalStore.openWorktreeBlocked(branches);
  return branches.length > 0;
}

/** Check out one of `branches`, the local ones on commit `hash`: the one that
 *  can be, or the user's choice of several. Those of other worktrees can only be
 *  opened there, which is offered when there are no others. */
export function checkoutBranchOf(hash: string, branches: readonly string[]): void {
  const free = branches.filter(name => !branchStore.otherWorktreeOf(name));
  if (free.length > 1) modalStore.openCheckoutCommit(hash);
  else if (free.length === 1) checkoutBranch(free[0], false, {}, true);
  else showWorktreesOf(branches);
}

/**
 * Check out local branch `ref`. A branch used by another worktree can't be
 * checked out here; one behind its upstream offers a fast-forward first
 * (unless `skipBehindCheck`). `dirtyPayload` set = local changes already
 * handled (from the checkout modal), so no dirty check.
 */
export function checkoutBranch(ref: string, pullAfter = false, dirtyPayload: DirtyPayload = {}, skipBehindCheck = false): void {
  if (showWorktreesOf([ref])) return;
  // Local changes are settled first, so a fast-forward that checks the branch
  // out carries the user's choice for them.
  const proceed = (payload: DirtyPayload) => {
    const branch = skipBehindCheck ? undefined : branchStore.localBranches.find(b => b.name === ref);
    if (branch?.behind && branch.behind > 0 && branch.upstream) {
      modalStore.openFastForward(ref, branch.upstream, payload, true);
    } else {
      postCheckout({ ref, pullAfter, ...payload });
    }
  };
  if (Object.keys(dirtyPayload).length > 0) {
    proceed(dirtyPayload);
    return;
  }
  requestDirtyState().then(dirty => {
    if (dirty) {
      const branchCommit = commitStore.commits.find(c =>
        c.refs.some(r => r.name === ref && (r.type === 'branch' || r.type === 'head')),
      );
      modalStore.openCheckoutCommit(branchCommit?.hash ?? ref, false, ref);
    } else {
      proceed({});
    }
  }).catch(() => { /* no reply: do nothing rather than check out blind */ });
}

/** Check out remote branch `remoteName` (`origin/x`): the local branch that
 *  tracks it or shares its name if there is one, else offer to create it. */
export function checkoutRemoteBranch(remoteName: string, branchName: string, dirtyPayload: DirtyPayload = {}): void {
  const locals = branchStore.localBranches;
  const local = locals.find(b => b.upstream === remoteName) ?? locals.find(b => b.name === branchName);
  if (local) {
    checkoutBranch(local.name, false, dirtyPayload);
  } else if (Object.keys(dirtyPayload).length > 0) {
    modalStore.openCheckoutRemote(remoteName, branchName, false, dirtyPayload);
  } else {
    requestDirtyState()
      .then(dirty => modalStore.openCheckoutRemote(remoteName, branchName, dirty))
      .catch(() => { /* no reply: do nothing rather than check out blind */ });
  }
}

/** Check out tag `name` (detached HEAD) by its full ref, so a branch of the
 *  same name doesn't win the lookup. */
export function checkoutTag(name: string): void {
  checkoutDetached(tagRef(name));
}

/** A remote branch badge double-clicked (or Enter): fast-forward the local
 *  branch tracking it when that is behind and free to move, else check the
 *  remote branch out (its tracking branch, if any). */
function checkoutRemoteBadge(remote: string, name: string): void {
  const full = `${remote}/${name}`;
  const tracking = branchStore.localBranches.find(b => b.upstream === full);
  const inOtherWorktree = !!tracking && !!branchStore.otherWorktreeOf(tracking.name);
  if (tracking && (tracking.behind ?? 0) > 0 && !inOtherWorktree) modalStore.openFastForward(tracking.name, full);
  else checkoutRemoteBranch(full, name);
}

/**
 * A ref badge double-clicked (or Enter): check out what it names. Returns
 * false for a badge with nothing to check out (HEAD, where we already are,
 * and a stash), which then acts as its row.
 */
export function checkoutRefBadge(ref: Ref): boolean {
  switch (ref.type) {
    case 'branch': checkoutBranch(ref.name, false, {}, true); return true;
    case 'remote-branch': checkoutRemoteBadge(ref.remote, ref.name); return true;
    case 'tag': checkoutTag(ref.name); return true;
    case 'head':
    case 'stash': return false;
  }
}
