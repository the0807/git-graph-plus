import { suppressTooltips } from './actions/tooltip';

/**
 * What an open context menu needs from the page: `close` runs once the user
 * turns to something else. The returned cleanup runs when the menu goes, and
 * gives focus back to `opener`.
 */
export function watchOpenMenu(menu: HTMLElement, opener: HTMLElement | null, close: () => void): () => void {
  // Hover tooltips out-rank the menu on z-index; keep them hidden while it's
  // open so a stray mousemove can't pop one over the menu (issue #19).
  const releaseTooltips = suppressTooltips();
  function handleClickOutside(e: MouseEvent) {
    const target = e.target as Node;
    if (!menu.contains(target)) {
      close();
    }
  }
  function handleEscape(e: KeyboardEvent) {
    if (e.key === 'Escape') { close(); }
  }
  // The menu is fixed at the click point, so once the content under it moves
  // it points at the wrong row: close on any scroll/wheel outside the menu
  // (scroll doesn't bubble, hence capture) and on resize, like native menus.
  function handleScrollOutside(e: Event) {
    const target = e.target as Node | null;
    if (!target || !menu.contains(target)) close();
  }
  window.addEventListener('mousedown', handleClickOutside);
  window.addEventListener('keydown', handleEscape);
  window.addEventListener('scroll', handleScrollOutside, true);
  window.addEventListener('wheel', handleScrollOutside, { capture: true, passive: true });
  window.addEventListener('resize', close);
  // A click outside the webview (VS Code's editor, sidebar, ...) never
  // arrives as a mousedown here; the window losing focus closes the menu,
  // like VS Code's own menus.
  let windowBlurred = false;
  function handleBlur() {
    windowBlurred = true;
    close();
  }
  window.addEventListener('blur', handleBlur);
  return () => {
    // Back to the row/button the menu was opened from, unless focus has
    // already moved on (e.g. the chosen action opened a modal). A blurred
    // frame keeps its activeElement, so that check alone can't tell that
    // focus left the webview: never pull it back after a window blur.
    const active = document.activeElement;
    const focusStillHere = !active || active === document.body || menu.contains(active);
    if (!windowBlurred && focusStillHere && opener?.isConnected) opener.focus({ preventScroll: true });
    releaseTooltips();
    window.removeEventListener('mousedown', handleClickOutside);
    window.removeEventListener('keydown', handleEscape);
    window.removeEventListener('scroll', handleScrollOutside, true);
    window.removeEventListener('wheel', handleScrollOutside, { capture: true });
    window.removeEventListener('resize', close);
    window.removeEventListener('blur', handleBlur);
  };
}
