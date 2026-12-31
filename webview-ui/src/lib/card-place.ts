/** Between a hover card and what it is about. */
const GAP = 6;
/** Kept free at the sides of the view. */
const MARGIN = 10;

interface CardPlace { below: boolean; style: string }

const leftInside = (anchor: DOMRect, width: number, margin: number) =>
  Math.max(margin, Math.min(anchor.left, window.innerWidth - width - margin));

/** Whether a card of this height goes under `anchor`, or over it: only where
 *  that has the room which is missing under it. */
export function cardSide(anchor: DOMRect, height: number, gap = GAP): CardPlace {
  const under = window.innerHeight - anchor.bottom;
  const below = under >= gap + height || under >= anchor.top;
  return { below, style: below ? `top: ${anchor.bottom + gap}px;` : `bottom: ${window.innerHeight - anchor.top + gap}px;` };
}

/** Where a hover card of this size goes: on that side, from the anchor's left
 *  edge, inside the view. */
export function cardPlace(anchor: DOMRect, { width, height }: { width: number; height: number }, gap = GAP): CardPlace {
  const { below, style } = cardSide(anchor, height, gap);
  return { below, style: `left: ${leftInside(anchor, width, MARGIN)}px; ${style}` };
}

/** The same for a card that must be seen whole, as the mouse goes into it: where
 *  neither side has the room, it covers the anchor rather than leave the view. */
export function cardPlaceInside(anchor: DOMRect, { width, height }: { width: number; height: number }, margin = MARGIN): CardPlace {
  const below = anchor.bottom + GAP + height <= window.innerHeight - margin;
  const top = Math.max(margin, below ? anchor.bottom + GAP : anchor.top - GAP - height);
  return { below, style: `left: ${leftInside(anchor, width, margin)}px; top: ${top}px;` };
}
