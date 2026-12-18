/**
 * Follow a mouse drag that began with `start` (a mousedown) until the button
 * is released. `onMove` gets the offset from the starting point. With a
 * `cursor`, that cursor is kept and text selection disabled for the whole
 * page while dragging. Returns a function that ends the drag early; call it
 * when the component goes away mid-drag.
 */
export function trackDrag(
  start: MouseEvent,
  onMove: (dx: number, dy: number) => void,
  options: { cursor?: string; onEnd?: () => void } = {},
): () => void {
  const { clientX: x0, clientY: y0 } = start;
  const body = document.body.style;
  if (options.cursor) {
    body.userSelect = 'none';
    body.cursor = options.cursor;
  }
  let active = true;
  // A button released outside the webview sends no mouseup here: the next
  // move comes back with no button held, so the drag ends there instead of
  // following the mouse.
  const move = (e: MouseEvent) => {
    if (e.buttons === 0) { end(); return; }
    onMove(e.clientX - x0, e.clientY - y0);
  };
  const end = () => {
    if (!active) return;
    active = false;
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', end);
    window.removeEventListener('blur', end);
    if (options.cursor) {
      body.userSelect = '';
      body.cursor = '';
    }
    options.onEnd?.();
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end);
  // Focus leaving the webview (the release landed in another part of VS Code).
  window.addEventListener('blur', end);
  return end;
}
