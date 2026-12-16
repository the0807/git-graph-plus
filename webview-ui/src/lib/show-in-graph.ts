import { commitStore } from './stores/commits.svelte';
import { uiStore } from './stores/ui.svelte';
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
