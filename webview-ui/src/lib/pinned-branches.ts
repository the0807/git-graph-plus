import { isRemoteBranch } from '../../../src/git/branch-kind';
import { branchPairs } from '../../../src/git/branch-pairs';
import { HEADS_PREFIX, REMOTES_PREFIX } from '../../../src/git/ref-names';
import type { MenuAction } from '../components/common/ContextMenu.svelte';
import { t } from './i18n/index.svelte';
import { branchStore } from './stores/branches.svelte';
import { commitStore } from './stores/commits.svelte';
import { uiStore } from './stores/ui.svelte';
import { getVsCodeApi } from './vscode-api';

/** The pinned branches there still are, so that none trades places with a
 *  deleted one, and one of each pair. All of them until the branches are loaded. */
function existingPins(pairs: ReadonlyMap<string, string>): string[] {
  const { branches } = branchStore;
  if (branches.length === 0) return [...commitStore.pinnedBranches];
  const existing = new Set(branches.map(b => (isRemoteBranch(b) ? REMOTES_PREFIX : HEADS_PREFIX) + b.name));
  const pins: string[] = [];
  for (const ref of commitStore.pinnedBranches) {
    const pair = pairs.get(ref);
    if (existing.has(ref) && !(pair !== undefined && pins.includes(pair))) pins.push(ref);
  }
  return pins;
}

/** Pin the branch `ref` (a full ref) to the graph's left, or unpin and reorder
 *  a pinned one, also when it was its pair that got pinned. Not in a slice,
 *  which would be replaced with the normal graph. */
export function pinItems(ref: string): MenuAction[] {
  if (uiStore.slice) return [];
  const pairs = branchPairs(branchStore.branches);
  const pins = existingPins(pairs);
  const save = (label: string, branches: string[]): MenuAction => ({
    label,
    action: () => getVsCodeApi().postMessage({ type: 'setPinnedBranches', payload: { branches } }),
  });
  const at = pins.findIndex(pin => pin === ref || pairs.get(pin) === ref);
  if (at < 0) return [save(t('graph.pinLeft'), [...pins, ref])];
  const others = pins.toSpliced(at, 1);
  const movedTo = (index: number) => others.toSpliced(index, 0, pins[at]);
  return [
    save(t('graph.unpin'), others),
    ...(at > 0 ? [save(t('graph.movePinLeft'), movedTo(at - 1))] : []),
    ...(at < pins.length - 1 ? [save(t('graph.movePinRight'), movedTo(at + 1))] : []),
  ];
}
