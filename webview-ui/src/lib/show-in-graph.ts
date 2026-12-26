import { commitStore } from './stores/commits.svelte';
import { uiStore } from './stores/ui.svelte';
import type { GraphSlice } from './types';
import { getVsCodeApi } from './vscode-api';

/**
 * Select a commit in the graph and scroll it into view (Reflog "Show in
 * Graph", a parent link, a sidebar reveal). A commit hidden by Simplify or a
 * fold is unhidden first; one outside the loaded window is fetched as a
 * pinned slice, and that logData finishes the jump.
 */
export function showInGraph(hash: string): void {
  uiStore.viewMode = 'graph';
  if (commitStore.hiddenHashes.has(hash)) {
    commitStore.ensureVisible(hash, () => showInGraph(hash));
    return;
  }
  const commit = commitStore.getCommit(hash);
  if (commit) {
    // selectCommit, not selectSingle: a reveal must never toggle the selection
    // off when the commit is already selected.
    uiStore.selectCommit(commit.hash);
    uiStore.requestReveal(commit.hash);
  } else {
    getVsCodeApi().postMessage({ type: 'revealCommitInGraph', payload: { hash } });
  }
}

/** The host sent a part of the history to show in place of the loaded window. */
export function showSlice(slice: GraphSlice): void {
  uiStore.slice = slice;
  // The commit asked for, or a file's latest change with its diff.
  const hash = slice.kind === 'commit' ? slice.hash : commitStore.commits[0]?.hash;
  if (!hash) return;
  // selectCommit, not selectSingle: a reveal must never toggle the selection
  // off when the commit is already selected.
  uiStore.selectCommit(hash);
  uiStore.requestReveal(hash);
}

/** List the commits that changed a file. `from`: a commit that has it. */
export function showFileHistory(path: string, from?: string): void {
  // The list is in the graph, which a full screen details panel covers.
  uiStore.commitDetailFullscreen = false;
  uiStore.fullscreenForDiff = false;
  commitStore.setLoading(true);
  getVsCodeApi().postMessage({ type: 'getFileHistory', payload: { path, from } });
}
