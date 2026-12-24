/** Whether a toolbar dropdown is open. */
export class Dropdown {
  open = $state(false);

  toggle = (): void => { this.open = !this.open; };
  close = (): void => { this.open = false; };

  /** For the window: Esc closes the dropdown (mirrors an outside click).
   *  Open, it is the foreground layer, so Esc must dismiss only it: stop the
   *  event so App's global Esc handler doesn't also close the bottom panel
   *  underneath. The toolbar's listeners are registered before App's (children
   *  mount before the parent's onMount), so stopImmediatePropagation here
   *  reliably pre-empts that handler. */
  onkeydown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this.open) return;
    this.open = false;
    // Drop focus from the trigger button so the keyboard :focus-visible
    // outline doesn't linger on it after the menu is dismissed.
    (document.activeElement as HTMLElement | null)?.blur();
    e.stopImmediatePropagation();
    e.preventDefault();
  };
}
