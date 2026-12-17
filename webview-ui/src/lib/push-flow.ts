import { branchStore } from './stores/branches.svelte';
import { modalStore } from './stores/modals.svelte';
import { t } from './i18n/index.svelte';
import { getVsCodeApi } from './vscode-api';

/**
 * Open the Push modal for the current branch, or say why it can't be pushed:
 * no remote to push to, or a detached HEAD, which has no branch to push.
 */
export function openPushFlow(): void {
  const remote = branchStore.defaultRemote;
  if (!remote) { modalStore.openNoRemotesError(); return; }
  if (!branchStore.currentBranch) {
    getVsCodeApi().postMessage({ type: 'showNotification', payload: { message: t('push.needsBranch') } });
    return;
  }
  modalStore.openPush(remote);
}
