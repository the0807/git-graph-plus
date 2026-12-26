import { commitStore } from './stores/commits.svelte';
import { uiStore } from './stores/ui.svelte';
import type { GraphSlice } from './types';
import { getVsCodeApi } from './vscode-api';

/**
 * Select a commit in the graph and scroll it into view (Reflog "Show in
 * Graph", a parent link, a sidebar reveal). A commit hidden by Simplify or a
 * fold is unhidden first. For one outside the loaded window the host loads
 * more, or a pinned slice, and that logData finishes the jump. `scrollOnly`
 * leaves the selection as it is, as stepping through search results does.
 */
export function showInGraph(hash: string, scrollOnly?: boolean): void {
  uiStore.viewMode = 'graph';
  if (commitStore.hiddenHashes.has(hash)) {
    commitStore.ensureVisible(hash, () => showInGraph(hash, scrollOnly));
    return;
  }
  const commit = commitStore.getCommit(hash);
  if (commit) {
    // selectCommit, not selectSingle: a reveal must never toggle the selection
    // off when the commit is already selected.
    if (!scrollOnly) uiStore.selectCommit(commit.hash);
    uiStore.requestReveal(commit.hash);
  } else {
    getVsCodeApi().postMessage({ type: 'revealCommitInGraph', payload: { hash, scrollOnly } });
  }
}

/** The host sent the history of a commit in place of the loaded window. */
export function showSlice(slice: GraphSlice): void {
  uiStore.slice = slice;
  // selectCommit, not selectSingle: a reveal must never toggle the selection
  // off when the commit is already selected.
  uiStore.selectCommit(slice.hash);
  uiStore.requestReveal(slice.hash);
}
