import { branchStore } from './stores/branches.svelte';
import { checkoutProgress } from './stores/checkout-progress.svelte';
import { commitStore } from './stores/commits.svelte';
import { modalStore } from './stores/modals.svelte';
import { branchInWorktree } from './branch-in-worktree';
import { requestDirtyState } from './utils/dirty-check';
import type { DirtyPayload } from './utils/dirty-payload';
import { getVsCodeApi, type WebviewMessage } from './vscode-api';
import type { LocalBranch, Ref } from './types';
import { tagRef } from '../../../src/git/ref-names';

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
  const branches = refs.flatMap(ref => branchInWorktree(ref) ?? []);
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
    if (branch?.upstream && canFastForward(branch)) {
      modalStore.openFastForward(ref, branch.upstream, payload, true);
    } else {
      postCheckout({ ref, pullAfter, ...payload });
    }
  };
  // Already on it (its remote branch was checked out): nothing to leave, so
  // nothing to ask about local changes. The modal would offer the other
  // branches of its commit, or the commit itself, and move off the branch.
  if (Object.keys(dirtyPayload).length > 0 || branchStore.currentBranch?.name === ref) {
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

/** Have the host fast-forward local branch `local` to remote branch `remote`,
 *  checking it out first unless `noCheckout`. That leaves the working tree
 *  alone, so there `dirtyPayload` doesn't matter. */
export function postFastForward(local: string, remote: string, noCheckout: boolean, dirtyPayload: DirtyPayload): void {
  if (!noCheckout) checkoutProgress.start(local, 'fastForward');
  getVsCodeApi().postMessage({ type: 'fastForward', payload: { local, remote, noCheckout, ...(noCheckout ? {} : dirtyPayload) } });
}

/** What the checkout modal does with a branch that only lacks commits of its
 *  upstream: check it out and bring them in, only bring them in, or only check it out. */
export type BehindChoice = 'fast-forward' | 'in-place' | 'checkout';

/** Whether `branch` only lacks commits of its upstream. One that also has its
 *  own can't be fast-forwarded: git refuses that. */
export function canFastForward(branch: LocalBranch): boolean {
  return !!branch.upstream && !branch.upstreamIsLocal && branch.behind > 0 && branch.ahead === 0;
}

/** Go on with the local branch that tracks `remoteName`: the only one, the
 *  current one if it can be fast-forwarded, else the user's choice in the
 *  checkout modal, which starts at the one named like it. `inPlace`: a branch
 *  that needs no asking is fast-forwarded without checking it out. Returns
 *  false when none tracks it. */
function withTrackingBranch(remoteName: string, branchName: string, inPlace: boolean, dirtyPayload: DirtyPayload = {}): boolean {
  const tracking = branchStore.localBranches.filter(b => b.upstream === remoteName && !b.upstreamIsLocal);
  if (tracking.length === 0) return false;
  // Those of other worktrees can't be checked out here.
  const here = tracking.filter(b => !branchStore.otherWorktreeOf(b.name));
  const only = tracking.length === 1 ? tracking[0]
    : here.find(b => b.current && canFastForward(b)) ?? (here.length === 1 && !here[0].current ? here[0] : undefined);
  const others = here.filter(b => !b.current).map(b => b.name);
  if (only) {
    if (inPlace && canFastForward(only)) modalStore.openFastForward(only.name, remoteName, dirtyPayload);
    else checkoutBranch(only.name, false, dirtyPayload);
  } else if (others.length > 0) {
    modalStore.openCheckoutTracking({ remote: remoteName, branches: others, dirtyPayload }, branchName);
  } else {
    showWorktreesOf(tracking.map(b => b.name));
  }
  return true;
}

/** Check out remote branch `remoteName` (`origin/x`): a local branch that
 *  tracks it or shares its name if there is one, else offer to create it. */
export function checkoutRemoteBranch(remoteName: string, branchName: string, dirtyPayload: DirtyPayload = {}): void {
  if (withTrackingBranch(remoteName, branchName, false, dirtyPayload)) return;
  const local = branchStore.localBranches.find(b => b.name === branchName);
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
 *  branch tracking it when it only lacks commits (in its worktree, if another
 *  has it), else check the remote branch out (its tracking branch, if any). */
function checkoutRemoteBadge(remote: string, name: string): void {
  const full = `${remote}/${name}`;
  if (!withTrackingBranch(full, name, true)) checkoutRemoteBranch(full, name);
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
