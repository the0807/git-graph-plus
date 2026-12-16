import { branchStore } from './stores/branches.svelte';
import { commitStore } from './stores/commits.svelte';
import { modalStore } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';
import { requestDirtyState } from './utils/dirty-check';
import type { DirtyPayload } from './utils/dirty-payload';
import { getVsCodeApi } from './vscode-api';

/**
 * Checkout flows started from the graph (row/badge double-click, menus) and
 * continued from its modals (checkout commit, fast-forward). A dirty working
 * tree asks how to handle local changes first; with no dirty-state reply (host
 * busy or panel closing) nothing is checked out, since checking out blind
 * could lose changes.
 */

/** Check out `hash` itself (detached HEAD), even when branches point at it. */
export function checkoutDetached(hash: string): void {
  requestDirtyState().then(dirty => {
    if (dirty) modalStore.openCheckoutCommit(hash, true);
    else getVsCodeApi().postMessage({ type: 'checkout', payload: { ref: hash, pullAfter: false } });
  }).catch(() => { /* no reply: do nothing rather than check out blind */ });
}

/**
 * Check out local branch `ref`. A branch used by another worktree can't be
 * checked out here; one behind its upstream offers a fast-forward first
 * (unless `skipBehindCheck`). `dirtyPayload` set = local changes already
 * handled (from the checkout modal), so no dirty check.
 */
export function checkoutBranch(ref: string, pullAfter = false, dirtyPayload: DirtyPayload = {}, skipBehindCheck = false): void {
  const wt = branchStore.worktrees.find(w => !w.isMain && w.branch === ref);
  if (wt) {
    const home = uiStore.homeDir;
    const displayPath = home && wt.path.startsWith(home) ? '~' + wt.path.substring(home.length) : wt.path;
    modalStore.openWorktreeBlocked(ref, wt.path, displayPath);
    return;
  }
  if (!skipBehindCheck) {
    const branch = branchStore.localBranches.find(b => b.name === ref);
    if (branch?.behind && branch.behind > 0 && branch.upstream) {
      modalStore.openFastForward(ref, branch.upstream, dirtyPayload);
      return;
    }
  }
  if (Object.keys(dirtyPayload).length > 0) {
    getVsCodeApi().postMessage({ type: 'checkout', payload: { ref, pullAfter, ...dirtyPayload } });
    return;
  }
  requestDirtyState().then(dirty => {
    if (dirty) {
      const branchCommit = commitStore.commits.find(c =>
        c.refs.some(r => r.name === ref && (r.type === 'branch' || r.type === 'head')),
      );
      modalStore.openCheckoutCommit(branchCommit?.hash ?? ref);
    } else {
      getVsCodeApi().postMessage({ type: 'checkout', payload: { ref, pullAfter } });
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

/** A remote branch badge double-clicked (or Enter): fast-forward the local
 *  branch tracking it, else check the remote branch out. */
export function checkoutRemoteBadge(remote: string, name: string): void {
  const full = `${remote}/${name}`;
  const tracking = branchStore.localBranches.find(b => b.upstream === full);
  if (tracking) modalStore.openFastForward(tracking.name, full);
  else checkoutRemoteBranch(full, name);
}
