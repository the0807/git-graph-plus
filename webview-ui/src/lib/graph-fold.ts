import { commitStore } from './stores/commits.svelte';
import { getVsCodeApi } from './vscode-api';
import { t } from './i18n/index.svelte';
import type { GraphDots } from '../../../src/git/graph-dots';

// Merges folded in the graph, and the commits hidden beneath a row (#95).

export type Fold = 'collapsed' | 'expanded';

export function setMergeCollapsed(hash: string, collapsed: boolean): void {
  getVsCodeApi().postMessage({ type: 'setMergeCollapsed', payload: { hash, collapsed } });
}

/**
 * Which shown merges are open / folded, for the "Collapse/Expand all merges"
 * menu items: all open → Collapse all only, all folded → Expand all only,
 * a mix → both.
 */
export function mergeFoldState({ marks }: Pick<GraphDots, 'marks'>): { anyExpanded: boolean; anyCollapsed: boolean } {
  let anyExpanded = false, anyCollapsed = false;
  for (const d of Object.values(marks)) {
    if (d.fold === 'expanded') anyExpanded = true;
    else if (d.fold === 'collapsed') anyCollapsed = true;
    if (anyExpanded && anyCollapsed) break;
  }
  return { anyExpanded, anyCollapsed };
}

/** Commits hidden beneath a row: folded under a collapsed merge plus any
 *  Simplify-hidden run right below it, shown as one +N badge. */
export function hiddenCommits(hash: string): { count: number; label: string } {
  const merge = commitStore.collapsedCount[hash] ?? 0;
  const simplify = commitStore.simplifiedCount[hash] ?? 0;
  const count = merge + simplify;
  if (count === 0) return { count, label: '' };
  const label = merge > 0 && simplify > 0
    ? t('graph.hiddenCommitsSplit', { count: String(count), merge: String(merge), simplify: String(simplify) })
    : t('graph.hiddenCommits', { count: String(count) });
  return { count, label };
}
