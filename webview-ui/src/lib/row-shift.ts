/**
 * How many rows the commit in `row` of `before` moved by in the new list, whose
 * rows `position` gives. When that commit is gone, the nearest one still there
 * stands in for it, those below first. Null when the lists share no commit.
 */
export function rowShift(
  before: readonly { hash: string }[],
  row: number,
  position: (hash: string) => number | undefined,
): number | null {
  const shiftOf = (i: number): number | null => {
    const now = position(before[i].hash);
    return now === undefined ? null : now - i;
  };
  for (let i = row; i < before.length; i++) {
    const shift = shiftOf(i);
    if (shift !== null) return shift;
  }
  for (let i = Math.min(row, before.length) - 1; i >= 0; i--) {
    const shift = shiftOf(i);
    if (shift !== null) return shift;
  }
  return null;
}
