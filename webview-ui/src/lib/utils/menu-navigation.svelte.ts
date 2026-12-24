import { tick } from 'svelte';

/** Enabled items of one menu level (top level or the open submenu). */
export function levelItems(scope: Element | null | undefined): HTMLElement[] {
  if (!scope) return [];
  return [...scope.querySelectorAll<HTMLElement>(
    ':scope > .menu-item:not(:disabled), :scope > .submenu-wrapper > .menu-item:not(:disabled)',
  )];
}

export function focusItem(el: HTMLElement | undefined): void {
  el?.focus({ preventScroll: true });
}

/** Focus and submenus of a context menu, by keyboard and pointer. */
export class MenuNavigation {
  activeSubmenu = $state<number | null>(null);
  submenuOnLeft = $state(false);
  submenuOffsetY = $state(0);

  constructor(private readonly menu: () => HTMLElement | undefined, private readonly close: () => void) {}

  openSubmenu(idx: number, wrapper: HTMLElement, childCount: number): void {
    this.activeSubmenu = idx;
    const rect = wrapper.getBoundingClientRect();
    this.submenuOnLeft = rect.right + 190 > window.innerWidth;
    const submenuHeight = childCount * 30 + 8;
    const overflow = rect.top + submenuHeight - window.innerHeight + 4;
    this.submenuOffsetY = overflow > 0 ? -overflow : 0;
  }

  private submenuEl(): HTMLElement | null { return this.menu()?.querySelector<HTMLElement>('.submenu') ?? null; }

  private parentItem(): HTMLElement | undefined {
    return this.menu()?.querySelector<HTMLElement>('.submenu-wrapper > .menu-item.submenu-active') ?? undefined;
  }

  async enterSubmenu(idx: number, trigger: HTMLElement, childCount: number): Promise<void> {
    const wrapper = trigger.closest<HTMLElement>('.submenu-wrapper');
    if (!wrapper) return;
    this.openSubmenu(idx, wrapper, childCount);
    await tick();
    focusItem(levelItems(this.submenuEl())[0]);
  }

  private leaveSubmenu(): void {
    const parent = this.parentItem();
    this.activeSubmenu = null;
    focusItem(parent);
  }

  // Native-menu keys: ↑/↓ (wrapping), Home/End, → / Enter into a submenu,
  // ← / Esc back out, Esc at the top closes. Handled on the menu element and
  // stopped there so window-level shortcuts (graph ↑/↓ navigation, Esc closing
  // the details panel) don't also fire.
  onkeydown = (e: KeyboardEvent): void => {
    const inSub = this.activeSubmenu !== null && !!this.submenuEl()?.contains(document.activeElement);
    const items = levelItems(inSub ? this.submenuEl() : this.menu());
    const i = items.indexOf(document.activeElement as HTMLElement);
    const active = document.activeElement as HTMLElement | null;
    let handled = true;
    switch (e.key) {
      case 'ArrowDown': focusItem(items[(i + 1) % items.length]); break;
      case 'ArrowUp': focusItem(items[(i - 1 + items.length) % items.length]); break;
      case 'Home': focusItem(items[0]); break;
      case 'End': focusItem(items[items.length - 1]); break;
      case 'ArrowRight':
        if (!inSub && active?.classList.contains('has-children')) active.click();
        break;
      case 'ArrowLeft':
        if (inSub) this.leaveSubmenu();
        break;
      case 'Escape':
        if (inSub) this.leaveSubmenu(); else this.close();
        break;
      case 'Tab': break; // stay inside the menu, like native menus
      default: handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  };
}
