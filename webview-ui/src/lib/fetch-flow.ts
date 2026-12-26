import type { TagClash, TagReplacement } from '../../../src/git/types';
import { branchStore } from './stores/branches.svelte';
import { modalStore } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';
import { onHostMessage, requestFromHost, type HostRequest, type ResponsePayload } from './utils/host-request';
import { getVsCodeApi } from './vscode-api';

/** The host gives up on a remote earlier; this is for a reply that never comes. */
const TAG_CHECK_TIMEOUT_MS = 90_000;

/** Which tags a fetch would leave alone, as the remote (or, without one, any
 *  remote) has them elsewhere. Null when that could not be read. */
export function requestTagClashes(remote: string | undefined): HostRequest<ResponsePayload<'tagClashes'>> {
  return requestFromHost('tagClashes', requestId => ({ type: 'getTagClashes', payload: { requestId, remote } }), TAG_CHECK_TIMEOUT_MS);
}

/** Fetch `remote`, or every remote without one. `tagsChecked`: the user knows
 *  which tags stay different, so the host needn't tell. */
function postFetch(remote: string | undefined, tagsChecked: boolean, replaceTags: TagReplacement[] = []): void {
  uiStore.operating = 'fetch';
  getVsCodeApi().postMessage({ type: 'fetch', payload: { remote, prune: true, tagsChecked, replaceTags } });
}

/** Tags the user chose to keep, while the page lives: a fetch without a modal
 *  asks again only when either side has moved. */
const kept = new Set<string>();
const keys = ({ name, local, remotes }: TagClash) => remotes.map(r => [name, local.oid, r.remote, r.oid].join('\0'));

let stopChecking: (() => void) | null = null;

/** Fetch the only remote, after asking in the Fetch modal about the tags that
 *  differ. */
function fetchCheckingTags(remote: string): void {
  stopChecking?.();
  uiStore.operating = 'fetch';
  const request = requestTagClashes(remote);
  const unlisten = onHostMessage(msg => {
    // The answer would be about the repository left behind.
    if (msg.type !== 'repoChanged' || msg.payload.what !== 'repo') return;
    stopChecking?.();
    if (uiStore.operating === 'fetch') uiStore.operating = null;
  });
  stopChecking = () => { request.cancel(); unlisten(); stopChecking = null; };
  const answered = (clashes: TagClash[] | null) => {
    stopChecking?.();
    const ask = clashes?.some(clash => keys(clash).some(key => !kept.has(key)));
    // Another modal can have been opened meanwhile: the fetch then keeps the
    // tags, and the host tells.
    if (!clashes || !ask || modalStore.anyOpen) { postFetch(remote, clashes !== null && !ask); return; }
    uiStore.operating = null;
    modalStore.openFetch(remote, clashes);
  };
  // Without an answer the fetch goes ahead: it says itself what is wrong.
  request.promise.then(({ clashes }) => answered(clashes), () => answered(null));
}

/** Fetch as chosen in the Fetch modal. `clashes` are the tags that differed;
 *  null when they couldn't be checked. */
export function fetchWithTags(remote: string | undefined, clashes: TagClash[] | null, replaceTags: TagReplacement[]): void {
  const replaced = new Set(replaceTags.map(tag => tag.name));
  for (const clash of clashes ?? []) if (!replaced.has(clash.name)) for (const key of keys(clash)) kept.add(key);
  postFetch(remote, clashes !== null, replaceTags);
}

/**
 * Fetch from the toolbar, the sidebar or the command palette: say so when
 * there is no remote, fetch a single remote straight away (nothing to
 * choose but tags that differ), and otherwise open the Fetch modal on the
 * current branch's remote.
 */
export function openFetchFlow(): void {
  const remote = branchStore.currentRemote;
  if (!remote) { modalStore.openNoRemotesError(); return; }
  if (branchStore.remotes.length === 1) {
    fetchCheckingTags(remote);
    return;
  }
  modalStore.openFetch(remote);
}
