import { commitStore } from './stores/commits.svelte';
import { pipelineStore } from './stores/pipelines.svelte';
import { signatureStore } from './stores/signatures.svelte';
import { uiStore } from './stores/ui.svelte';
import type { CommitGraphData } from './types';

// After the graph is replaced (refresh, rebase, amend, filter change), the
// previously selected commit may no longer exist in the new list. Clear such
// stale selections so the bottom panel closes instead of staying open, empty,
// and without a way to dismiss it (issue #74). Returns whether the whole
// selection was dropped.
function pruneInvalidSelection(): boolean {
  if (uiStore.multiSelectArmed) {
    const valid = uiStore.selectedCommitHashes.filter((h) => commitStore.getCommit(h));
    if (valid.length !== uiStore.selectedCommitHashes.length) {
      if (valid.length === 0) {
        uiStore.exitMultiSelect();
        uiStore.commitDetailFullscreen = false;
        return true;
      }
      uiStore.selectedCommitHashes = valid;
    }
    return false;
  }
  if (uiStore.selectedCommitHash && !commitStore.getCommit(uiStore.selectedCommitHash)) {
    uiStore.selectCommit(null);
    // Like the close button / Esc: don't let the next selection reopen the
    // panel straight into fullscreen.
    uiStore.commitDetailFullscreen = false;
    return true;
  }
  return false;
}

// After a rebase or a reset the graph follows HEAD. A selection the
// operation rewrote away moves to HEAD, so the details panel shows the new
// commit; a selection still in the graph is kept and the graph only scrolls.
export function revealHeadAfterOperation(selectionDropped: boolean, jumpToHead: () => void) {
  const head = commitStore.headHash;
  if (!head) return;
  if (!selectionDropped) { jumpToHead(); return; }
  commitStore.ensureVisible(head, () => {
    uiStore.selectCommit(head);
    uiStore.requestReveal(head);
  });
}

/** Show a new log: drop a selection it no longer holds, and let failed
 *  signatures and pipelines be asked for again for rows still on screen. True when the selection
 *  was dropped. */
export function applyLog(data: CommitGraphData): boolean {
  commitStore.setData(data);
  const selectionDropped = pruneInvalidSelection();
  signatureStore.retryFailed();
  pipelineStore.commits.retry();
  return selectionDropped;
}
