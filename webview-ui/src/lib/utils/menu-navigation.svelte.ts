import { tick } from 'svelte';
import { menuItemForKey } from '../menu-keys';
import { scaled } from '../ui-scale.svelte';

/** Enabled items of one menu level (top level or the open submenu). */
export function levelItems(scope: Element | null | undefined): HTMLElement[] {
  if (!scope) return [];
  return [...scope.querySelectorAll<HTMLElement>(
    ':scope > .menu-item:not(:disabled), :scope > .submenu-wrapper > .menu-item:not(:disabled)',
  )];
}

export function focusItem(el: HTMLElement | undefined): void {
  el?.focus({ preventScroll: true });
  // Only there: elsewhere it could scroll the page, which closes the menu.
  if (el?.closest('.context-menu.tall')) el.scrollIntoView({ block: 'nearest' });
}

/** An open submenu. */
interface OpenSubmenu {
  /** Its entry in the menu it opened from. */
  idx: number;
  wrapper: HTMLElement;
  onLeft: boolean;
  offsetY: number;
  /** Where it goes in the window: a menu that scrolls would cut it off. */
  place: string;
}

/** Focus and submenus of a context menu, by keyboard and pointer. The menu is
 *  level 0, a submenu opened from it level 1, and so on. */
export class MenuNavigation {
  /** The open submenus, that of level 1 first. */
  private open = $state.raw<readonly OpenSubmenu[]>([]);
  /** The menu is taller than the window, and scrolls. */
  tall = $state(false);

  constructor(private readonly menu: () => HTMLElement | undefined, private readonly close: () => void) {}

  /** Whether entry `idx` of a level has its submenu open. */
  isOpen(level: number, idx: number): boolean {
    return this.open[level]?.idx === idx;
  }

  onLeft(level: number): boolean {
    return this.open[level - 1]?.onLeft ?? false;
  }

  style(level: number): string {
    const submenu = this.open[level - 1];
    if (!submenu) return '';
    // Those further in are beside one that doesn't scroll.
    return this.tall && level === 1 ? submenu.place : `top: calc(-5px + ${submenu.offsetY}px);`;
  }

  /** Open the submenu of entry `idx` of a level, in place of any other there. */
  openSubmenu(level: number, idx: number, wrapper: HTMLElement, childCount: number): void {
    const submenu = this.placed(level, idx, wrapper, scaled(190), scaled(childCount * 30 + 8));
    this.open = [...this.open.slice(0, level), submenu];
  }

  /** Close the submenus opened from a level. */
  closeSubmenus(level: number): void {
    if (this.open.length > level) this.open = this.open.slice(0, level);
  }

  /** Place a submenu again by its real size, once it is drawn: action for it. */
  fit = (el: HTMLElement, level: number): void => {
    const submenu = this.open[level - 1];
    if (!submenu || el.offsetWidth === 0) return;
    const placed = this.placed(level - 1, submenu.idx, submenu.wrapper, Math.max(scaled(190), el.offsetWidth + scaled(10)), el.offsetHeight);
    this.open = this.open.map(other => (other === submenu ? placed : other));
  };

  private placed(level: number, idx: number, wrapper: HTMLElement, width: number, height: number): OpenSubmenu {
    const rect = wrapper.getBoundingClientRect();
    // One that opened to the left goes on that way: its menu is on the right.
    const onLeft = rect.right + width > window.innerWidth || (this.onLeft(level) && rect.left > width);
    const overflow = rect.top + height - window.innerHeight + 4;
    const offsetY = overflow > 0 ? -overflow : 0;
    const side = onLeft ? `right: ${window.innerWidth - rect.left}px; left: auto` : `left: ${rect.right}px`;
    return { idx, wrapper, onLeft, offsetY, place: `position: fixed; top: ${Math.max(0, rect.top - 5 + offsetY)}px; ${side};` };
  }

  /** The menu or submenu of a level. */
  private levelEl(level: number): HTMLElement | null {
    return (level === 0 ? this.menu() : this.menu()?.querySelector<HTMLElement>(`.submenu[data-level="${level}"]`)) ?? null;
  }

  /** The level the focus is in. */
  private focusedLevel(): number {
    let level = this.open.length;
    while (level > 0 && !this.levelEl(level)?.contains(document.activeElement)) level--;
    return level;
  }

  async enterSubmenu(level: number, idx: number, trigger: HTMLElement, childCount: number): Promise<void> {
    const wrapper = trigger.closest<HTMLElement>('.submenu-wrapper');
    if (!wrapper) return;
    this.openSubmenu(level, idx, wrapper, childCount);
    await tick();
    focusItem(levelItems(this.levelEl(level + 1))[0]);
  }

  /** Back from a level to the entry it opened from. */
  private leave(level: number): void {
    const parent = this.open[level - 1]?.wrapper.querySelector<HTMLElement>(':scope > .menu-item') ?? undefined;
    this.closeSubmenus(level - 1);
    focusItem(parent);
  }

  // Native-menu keys: ↑/↓ (wrapping), Home/End, → / Enter into a submenu,
  // ← / Esc back out, Esc at the top closes. Handled on the menu element and
  // stopped there so window-level shortcuts (graph ↑/↓ navigation, Esc closing
  // the details panel) don't also fire.
  onkeydown = (e: KeyboardEvent): void => {
    const level = this.focusedLevel();
    const active = document.activeElement as HTMLElement | null;
    let handled = true;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
      case 'Home':
      case 'End':
        // The submenu of the entry left behind, opened by the pointer.
        this.closeSubmenus(level);
        focusItem(menuItemForKey(e.key, levelItems(this.levelEl(level)), active));
        break;
      case 'ArrowRight':
        if (active?.classList.contains('has-children')) active.click();
        break;
      case 'ArrowLeft':
        if (level > 0) this.leave(level);
        break;
      case 'Escape':
        if (level > 0) this.leave(level); else this.close();
        break;
      case 'Tab': break; // stay inside the menu, like native menus
      default: handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  };
}
