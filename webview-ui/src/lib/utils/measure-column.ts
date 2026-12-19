/**
 * Width a column needs for the widest of `texts`, measured in `el`: a hidden
 * twin of a cell, so font fallback (e.g. Hangul), tabular-nums and padding
 * match the real cells exactly; canvas measureText ignores some of these and
 * came up a few pixels short. `fallback` where layout can't be measured.
 */
export function measureColumnWidth(
  el: HTMLElement | undefined,
  texts: string[],
  { min, max, fallback }: { min: number; max: number; fallback: number },
): number {
  if (!el) return fallback;
  let widest = 0;
  for (const text of texts) {
    el.textContent = text;
    widest = Math.max(widest, el.getBoundingClientRect().width);
  }
  el.textContent = '';
  if (!Number.isFinite(widest) || widest <= 0) return fallback;
  // +1 absorbs subpixel rounding between the measurement and the cells.
  return Math.min(max, Math.max(min, Math.ceil(widest) + 1));
}
