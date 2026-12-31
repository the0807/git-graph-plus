import { branchStore } from './stores/branches.svelte';
import { modalStore } from './stores/modals.svelte';
import { t } from './i18n/index.svelte';
import { getVsCodeApi } from './vscode-api';

/**
 * Open the Pull modal for the current branch, or for `branch`, which another
 * worktree has checked out (empty: a worktree without a branch). Says why when
 * there is nothing to pull from: no remote, a detached HEAD, or a branch
 * without an upstream (git pull would stop with "no tracking information").
 */
export function openPullFlow(branch?: string): void {
  if (branchStore.remotes.length === 0) { modalStore.openNoRemotesError(); return; }
  const pulled = branch === undefined ? branchStore.currentBranch : branchStore.localBranches.find(b => b.name === branch);
  const reason = !pulled ? t('pull.needsBranch') : !pulled.upstream ? t('pull.needsUpstream', { branch: pulled.name }) : null;
  if (reason) {
    getVsCodeApi().postMessage({ type: 'showNotification', payload: { message: reason } });
    return;
  }
  modalStore.openPull(pulled && !pulled.current ? pulled.name : '');
}
