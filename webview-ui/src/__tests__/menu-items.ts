import { menuEntries } from '../lib/menu';
import type { MenuAction, MenuItem } from '../components/common/ContextMenu.svelte';

/** The entries of a menu, separators left out. */
export function menuActions(items: readonly MenuItem[] | undefined): MenuAction[] {
  return menuEntries(items ?? []);
}

/** The labels of a menu's entries, separators left out. */
export function menuLabels(items: readonly MenuItem[] | undefined): string[] {
  return menuActions(items).map(i => i.label);
}

/** The entry labelled `label`; throws when there is none. */
export function menuAction(items: readonly MenuItem[] | undefined, label: string): MenuAction {
  const found = menuActions(items).find(i => i.label === label);
  if (!found) throw new Error(`no "${label}" menu item`);
  return found;
}
