// Issue #61: helpers for the "load history as you scroll" behaviour.

/** Commits fetched each time more history is loaded, by scrolling or the button. */
export const LOAD_MORE_COUNT = 50;

/** How far down the graph loads by itself to fill its view. Every refresh reads
 *  all of it again, so beyond that only a scroll or the button loads more. */
export const FILL_LIMIT = 10_000;

/** Distance from the bottom (px) that counts as "near the bottom". */
export const AUTO_LOAD_THRESHOLD_PX = 300;

/**
 * True when the scroll container is within `threshold` px of its bottom.
 * Content that fits the viewport counts as being at the bottom (there is
 * nothing left to scroll), and non-finite layout metrics are treated as
 * "not near the bottom" so a broken measurement never triggers a request.
 */
export function isNearBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  threshold: number = AUTO_LOAD_THRESHOLD_PX,
): boolean {
  if (!Number.isFinite(scrollTop) || !Number.isFinite(clientHeight) || !Number.isFinite(scrollHeight)) {
    return false;
  }
  return scrollHeight - (scrollTop + clientHeight) <= threshold;
}

/** The window to load next when rows of `rowsHeight` px leave a view of `height`
 *  px (0: none to fill) near its end, or null. Twice as far each time, as
 *  another 50 commits may all go into the same folded row. */
export function nextFill(rowsHeight: number, height: number, limit: number, scrollTop = 0): number | null {
  if (height <= 0 || limit <= 0 || limit >= FILL_LIMIT) return null;
  return isNearBottom(scrollTop, height, rowsHeight) ? Math.min(limit * 2, FILL_LIMIT) : null;
}
