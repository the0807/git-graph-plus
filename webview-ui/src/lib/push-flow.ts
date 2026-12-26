import { branchStore } from './stores/branches.svelte';
import { modalStore } from './stores/modals.svelte';
import { t } from './i18n/index.svelte';
import { getVsCodeApi } from './vscode-api';

/**
 * Open the Push modal for `branch`, else the current one, or say why it can't be pushed:
 * no remote to push to, or a detached HEAD, which has no branch to push.
 */
export function openPushFlow(branch?: string): void {
  const remote = branchStore.defaultRemote;
  if (!remote) { modalStore.openNoRemotesError(); return; }
  if (branch && branch !== branchStore.currentBranch?.name) {
    modalStore.openPush(remote, null, branch);
    return;
  }
  if (!branchStore.currentBranch) {
    getVsCodeApi().postMessage({ type: 'showNotification', payload: { message: t('push.needsBranch') } });
    return;
  }
  modalStore.openPush(remote);
}
