import { branchStore } from './stores/branches.svelte';
import { modalStore } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';
import { getVsCodeApi } from './vscode-api';

/**
 * Fetch from the toolbar, the sidebar or the command palette: say so when
 * there is no remote, fetch a single remote straight away (nothing to
 * choose), and otherwise open the Fetch modal on the current
 * branch's remote.
 */
export function openFetchFlow(): void {
  const remote = branchStore.currentRemote;
  if (!remote) { modalStore.openNoRemotesError(); return; }
  if (branchStore.remotes.length === 1) {
    uiStore.operating = 'fetch';
    getVsCodeApi().postMessage({ type: 'fetch', payload: { remote, prune: true } });
    return;
  }
  modalStore.openFetch(remote);
}
