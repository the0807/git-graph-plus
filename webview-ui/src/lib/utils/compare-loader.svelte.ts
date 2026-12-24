import { compareRequest } from '../compare-selection';
import { commitStore } from '../stores/commits.svelte';
import { uiStore } from '../stores/ui.svelte';
import { getVsCodeApi } from '../vscode-api';

/** Asks for the comparison of the commits selected together, whenever that
 *  selection changes. Call while the graph component is set up. */
export function loadSelectedComparison(): void {
  let lastCompareKey = '';
  $effect(() => {
    // Only fetch the comparison while the bottom panel is open — the panel hosts
    // CommitDetails, which is the listener for the compare/section responses.
    // Opening it via "View Changes" re-runs this effect and (re)loads the data.
    if (!uiStore.multiSelectArmed || !uiStore.showBottomPanel) { lastCompareKey = ''; return; }
    const req = compareRequest(uiStore.selectedCommitHashes, commitStore.commits);
    if (!req) { lastCompareKey = ''; return; }
    if (req.key === lastCompareKey) return;
    lastCompareKey = req.key;
    uiStore.comparing = true;
    uiStore.selectedCommitHash = null;
    uiStore.compareRef1 = req.ref1; uiStore.compareRef2 = req.ref2;
    getVsCodeApi().postMessage(req.message);
  });
}
