import type { ShowHead } from '../../../src/utils/message-bus';
import { sameGraph } from './same-graph';
import { commitStore } from './stores/commits.svelte';
import { pipelineStore } from './stores/pipelines.svelte';
import { pullRequestStore } from './stores/pull-requests.svelte';
import { graphViewStore } from './stores/graph-view';
import { rowFlashStore } from './stores/row-effects.svelte';
import { signatureStore } from './stores/signatures.svelte';
import { uiStore } from './stores/ui.svelte';
import type { CommitGraphData } from './types';
import { resumeGraph } from './view-memory';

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

// After a rebase or a reset the graph follows HEAD, and after a merge or a
// cherry-pick it only tints it ('tint'). A selection the operation rewrote away
// moves to HEAD, so the details panel shows the new commit; a selection still in
// the graph is kept and the graph only scrolls.
export function showHeadAfterOperation(show: ShowHead, selectionDropped: boolean, jumpToHead: () => void) {
  const head = commitStore.headHash;
  if (!head) return;
  if (show === 'tint') { rowFlashStore.show([head]); return; }
  if (!selectionDropped) { jumpToHead(); return; }
  commitStore.ensureVisible(head, () => {
    uiStore.selectCommit(head);
    uiStore.requestReveal(head);
  });
}

/** Whether the graph is to move to `data` (lib/utils/graph-morph.ts): it changed,
 *  by the user or in a terminal. Not for more history at its end, unless that
 *  `filled` a view with too few rows, nor for one commit's own history, which a
 *  jump brings. `linked`: a branch has another upstream, which only its badges show. */
function movesTo(data: CommitGraphData, filled: boolean, linked: boolean): boolean {
  if (commitStore.commits.length === 0 || data.slice) return false;
  if (commitStore.loadingMore && !filled) return false;
  // `loading`: another filter, which can change the badges alone, not in the log.
  return commitStore.loading || linked || !sameGraph(commitStore, data);
}

/** Show a new log: move the graph to it, drop a selection it no longer holds, and let failed
 *  signatures, pipelines and pull requests be asked for again for rows still on screen. True when the selection
 *  was dropped. */
export function applyLog(data: CommitGraphData, { filled = false, linked = false } = {}): boolean {
  graphViewStore.morph = movesTo(data, filled, linked);
  commitStore.setData(data);
  resumeGraph();
  const selectionDropped = pruneInvalidSelection();
  signatureStore.retryFailed();
  pipelineStore.commits.retry();
  pullRequestStore.retry();
  return selectionDropped;
}
