import type { MenuAction, MenuItem } from '../components/common/ContextMenu.svelte';
import type { Ref } from './types';
import { isRemoteHead, refLabel, REF_TYPE_ORDER } from './ref-badge';

/** A context-menu separator line. */
export const MENU_SEPARATOR: MenuItem = { separator: true };

/** The entries of a menu, separators left out. */
export function menuEntries(items: readonly MenuItem[]): MenuAction[] {
  return items.filter((i): i is MenuAction => !i.separator);
}

/**
 * The refs a commit's context menu lists, in menu order: the checked-out
 * branch, local branches, remote branches, tags, stashes, worktrees, each
 * group alphabetical. A remote's symbolic HEAD is left out.
 */
export function sortRefsForMenu(refs: readonly Ref[]): Ref[] {
  return refs
    .filter(r => !isRemoteHead(r))
    .sort((a, b) => (REF_TYPE_ORDER[a.type] - REF_TYPE_ORDER[b.type]) || refLabel(a).localeCompare(refLabel(b)));
}

/**
 * Join menu groups with a separator between them, skipping empty groups.
 * With `leadingSeparator` the first group is also separated from the items
 * above it.
 */
export function joinMenuGroups(groups: readonly (readonly MenuItem[])[], leadingSeparator = false): MenuItem[] {
  const out: MenuItem[] = [];
  for (const group of groups) {
    if (group.length === 0) continue;
    if (out.length > 0 || leadingSeparator) out.push(MENU_SEPARATOR);
    out.push(...group);
  }
  return out;
}
