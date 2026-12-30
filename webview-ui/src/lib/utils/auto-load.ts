// Issue #61: helpers for the "load history as you scroll" behaviour.

const MIN_LOAD_MORE = 200;
const MAX_LOAD_MORE = 5_000;

/** The window to load for more history, by scrolling or the button. Half as much
 *  again each time: the host reads and draws it from the top, so steps of one
 *  size would cost ever more for the same few rows. */
export function nextWindow(limit: number): number {
  return limit + Math.min(MAX_LOAD_MORE, Math.max(MIN_LOAD_MORE, Math.floor(limit / 2)));
}

/** How far down the graph loads by itself to fill its view. Every refresh reads
 *  all of it again, so beyond that only a scroll or the button loads more. */
export const FILL_LIMIT = 10_000;

/** Distance from the bottom (px) that counts as "near the bottom". */
export const AUTO_LOAD_THRESHOLD_PX = 300;

const MAX_LOAD_DISTANCE_VIEWS = 20;

/** The same for the graph, whose rows of `rowsHeight` px are in a view of `height`
 *  px: early enough for the commits to be there before a fast scroll gets to the
 *  end, also where git takes a second. A longer graph takes longer to read, and
 *  gets more at once, so that this doesn't ask for more again right after. */
export function graphLoadDistance(height: number, rowsHeight: number): number {
  return Math.max(AUTO_LOAD_THRESHOLD_PX, 3 * height, Math.min(rowsHeight / 4, MAX_LOAD_DISTANCE_VIEWS * height));
}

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
