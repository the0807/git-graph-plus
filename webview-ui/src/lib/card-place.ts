/** Between a hover card and what it is about. */
const GAP = 6;
/** Kept free at the sides of the view. */
const MARGIN = 10;

/** Where a hover card of this size goes: under `anchor`, or over it only where
 *  that has the room which is missing under it. */
export function cardPlace(anchor: DOMRect, { width, height }: { width: number; height: number }, gap = GAP): { below: boolean; style: string } {
  const under = window.innerHeight - anchor.bottom;
  const below = under >= gap + height || under >= anchor.top;
  const left = Math.max(MARGIN, Math.min(anchor.left, window.innerWidth - width - MARGIN));
  return { below, style: `left: ${left}px; ${below ? `top: ${anchor.bottom + gap}px` : `bottom: ${window.innerHeight - anchor.top + gap}px`};` };
}
