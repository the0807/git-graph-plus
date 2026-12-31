/** A commit on screen, with its row in the list. */
export interface ShownRow<T> { commit: T; index: number }

/**
 * The rows of a list in a range. A row that was in the last range too stays the
 * same object: what is drawn for it depends on it, and a scroll by one row
 * would else have every row on screen worked out again.
 */
export function createShownRows<T>() {
  let list: readonly T[] | null = null;
  let first = 0;
  let rows: ShownRow<T>[] = [];
  return (commits: readonly T[], { start, end }: { start: number; end: number }): ShownRow<T>[] => {
    const known = commits === list ? rows : [];
    const offset = start - first;
    rows = commits.slice(start, end).map((commit, i) => known[offset + i] ?? { commit, index: start + i });
    list = commits;
    first = start;
    return rows;
  };
}
