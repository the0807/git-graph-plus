// Closes a dropdown when the user presses the mouse or scrolls the wheel anywhere
// outside `node` (the wrapper holding both the toggle button and the dropdown).
//
// Unlike a full-screen click-catching backdrop, this never swallows the event:
// clicking a commit while a dropdown is open closes the dropdown AND selects the
// commit in one click, and the wheel scrolls the graph underneath as it closes -
// the same outside-press / outside-scroll behaviour as the context menu.
// A click outside the webview (VS Code's editor, sidebar, ...) never reaches
// it as a mousedown, so the window losing focus closes the dropdown too, like
// VS Code's own menus.
//
// Pass the close callback while the dropdown is open and null while it is closed.
export function dismissOutside(node: HTMLElement, close: (() => void) | null) {
  let current = close;

  function onOutside(e: Event) {
    if (!current) return;
    const target = e.target as Node | null;
    if (target && node.contains(target)) return;
    current();
  }

  function onBlur() {
    current?.();
  }

  // Capture so a handler that stops propagation can't keep the dropdown open.
  window.addEventListener('mousedown', onOutside, true);
  window.addEventListener('wheel', onOutside, { capture: true, passive: true });
  window.addEventListener('blur', onBlur);

  return {
    update(next: (() => void) | null) {
      current = next;
    },
    destroy() {
      window.removeEventListener('mousedown', onOutside, true);
      window.removeEventListener('wheel', onOutside, { capture: true });
      window.removeEventListener('blur', onBlur);
    }
  };
}
