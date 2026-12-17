import { branchStore } from './stores/branches.svelte';
import { modalStore } from './stores/modals.svelte';
import { t } from './i18n/index.svelte';
import { getVsCodeApi } from './vscode-api';

/**
 * Open the Pull modal for the current branch, or say why there is nothing
 * to pull from: no remote, a detached HEAD, or a branch without an upstream
 * (git pull would stop with "no tracking information").
 */
export function openPullFlow(): void {
  if (branchStore.remotes.length === 0) { modalStore.openNoRemotesError(); return; }
  const current = branchStore.currentBranch;
  const reason = !current ? t('pull.needsBranch') : !current.upstream ? t('pull.needsUpstream', { branch: current.name }) : null;
  if (reason) {
    getVsCodeApi().postMessage({ type: 'showNotification', payload: { message: reason } });
    return;
  }
  modalStore.openPull();
}
