import { untrack } from 'svelte';
import { motionOff } from '../motion.svelte';

/** As a panel opens (`.motion-panel` in motion.css), for what moves along with one. */
export const PANEL_TIMING = { duration: 200, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' };

/** The details panel grows to the full view and shrinks back, from its bottom
 *  edge. Call it while the component around the panel is set up, so that the
 *  old size is read before the page changes. */
export function followFullscreen(panel: () => HTMLElement | undefined, fullscreen: () => boolean): void {
  let shown = untrack(fullscreen);
  let before: DOMRect | undefined;
  $effect.pre(() => {
    if (fullscreen() !== shown) before = untrack(panel)?.getBoundingClientRect();
  });
  $effect(() => {
    if (fullscreen() === shown) return;
    shown = fullscreen();
    const el = untrack(panel);
    const from = before;
    before = undefined;
    if (!el || !from || untrack(motionOff)) return;
    const to = el.getBoundingClientRect();
    const top = from.top - to.top;
    // Shrinking, it lies over the graph, whose room is already as it will be.
    // Growing, it fills what the margin leaves.
    const size = (height: number) => (top < 0 ? { height: `${height}px` } : {});
    el.animate(
      [{ marginTop: `${top}px`, zIndex: 20, ...size(from.height) }, { marginTop: '0px', zIndex: 20, ...size(to.height) }],
      PANEL_TIMING,
    );
  });
}

/** Open or close a column from the width that was in its place. What is in it
 *  has its final width at once, or its text would wrap on the way. */
export function slideWidth(column: HTMLElement, from: number): void {
  const to = column.offsetWidth;
  if (motionOff() || from === to) return;
  // Read before the column has its first width.
  const width = `${column.clientWidth}px`;
  column.animate([{ width: `${from}px`, overflow: 'hidden' }, { width: `${to}px`, overflow: 'hidden' }], PANEL_TIMING);
  for (const child of column.children) child.animate([{ width }, { width }], PANEL_TIMING);
}
