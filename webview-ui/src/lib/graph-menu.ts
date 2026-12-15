import type { MenuItem } from '../components/common/ContextMenu.svelte';
import type { Ref } from './types';

/** A context-menu separator line. */
export const MENU_SEPARATOR: MenuItem = { separator: true, label: '', action: () => {} };

const REF_ORDER: Record<Ref['type'], number> = {
  head: 0, branch: 1, 'remote-branch': 2, tag: 3, stash: 4, 'working-dir': 5,
};

/**
 * The refs a commit's context menu lists, in menu order: the checked-out
 * branch, local branches, remote branches, tags, stashes, worktrees, each
 * group alphabetical. A remote's symbolic HEAD is left out.
 */
export function sortRefsForMenu(refs: readonly Ref[]): Ref[] {
  const label = (r: Ref) => (r.type === 'remote-branch' ? `${r.remote}/${r.name}` : r.name);
  return refs
    .filter(r => !(r.type === 'remote-branch' && r.name === 'HEAD'))
    .sort((a, b) => (REF_ORDER[a.type] - REF_ORDER[b.type]) || label(a).localeCompare(label(b)));
}

/**
 * Join menu groups with a separator between them, skipping empty groups.
 * With `leadingSeparator` the first group is also separated from the items
 * above it.
 */
export function joinMenuGroups(groups: readonly MenuItem[][], leadingSeparator = false): MenuItem[] {
  const out: MenuItem[] = [];
  for (const group of groups) {
    if (group.length === 0) continue;
    if (out.length > 0 || leadingSeparator) out.push(MENU_SEPARATOR);
    out.push(...group);
  }
  return out;
}
