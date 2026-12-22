import type { MenuItem } from '../../webview-ui/src/components/common/ContextMenu.svelte';
import type { SidebarMenus } from '../menus.mjs';
import type { SidebarRow, SidebarView } from '../worker/protocol';
import { languageOf } from '../worker/strings';

export interface ActionButton { command: string; icon: string; label: string }

const labelOf = (menus: SidebarMenus, id: string, language: string) => menus.labels[languageOf(language)][id];

/** The name of a section. */
export const viewName = (menus: SidebarMenus, view: SidebarView, language: string): string => labelOf(menus, view, language);

/** The buttons beside the name of an open section. */
export function titleButtons(menus: SidebarMenus, view: SidebarView, hasUpstream: boolean, language: string): ActionButton[] {
  return menus.title
    .filter(b => b.views.includes(view) && (b.hasUpstream === undefined || b.hasUpstream === hasUpstream))
    .map(({ command, icon }) => ({ command, icon, label: labelOf(menus, command, language) }));
}

const actionsOf = (menus: SidebarMenus, view: SidebarView, { context }: SidebarRow, inline: boolean) =>
  menus.item.filter(i => i.view === view && i.inline === inline && context !== undefined && i.contexts.includes(context));

/** The buttons at the end of a row. */
export function inlineActions(menus: SidebarMenus, view: SidebarView, row: SidebarRow, language: string): ActionButton[] {
  return actionsOf(menus, view, row, true).map(({ command, icon = 'circle' }) => ({ command, icon, label: labelOf(menus, command, language) }));
}

/** The context menu of a row; empty when it has none. */
export function menuItems(menus: SidebarMenus, view: SidebarView, row: SidebarRow, language: string, run: (command: string) => void): MenuItem[] {
  const items: MenuItem[] = [];
  let group: string | undefined;
  for (const action of actionsOf(menus, view, row, false)) {
    if (group !== undefined && action.group !== group) items.push({ separator: true });
    group = action.group;
    items.push({ label: labelOf(menus, action.command, language), danger: group.endsWith('danger'), action: () => run(action.command) });
  }
  return items;
}
