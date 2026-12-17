import { fullMessage } from '../../../src/git/commit-message';
import type { Commit } from './types';
import { branchStore } from './stores/branches.svelte';
import { modalStore } from './stores/modals.svelte';
import { getVsCodeApi } from './vscode-api';

/**
 * Open Amend for the HEAD commit, with its whole message, and bring Source
 * Control forward so the user can stage what to fold in. HEAD counts as
 * pushed when the branch tracks an upstream that exists and isn't behind it.
 */
export function openAmendFor(head: Commit): void {
  const cur = branchStore.currentBranch;
  const isPushed = !!cur?.upstream && !cur.upstreamGone && cur.ahead === 0;
  modalStore.openAmend({ hash: head.hash, subject: head.subject, message: fullMessage(head), isPushed });
  getVsCodeApi().postMessage({ type: 'openScmView', payload: { returnFocus: true } });
}
