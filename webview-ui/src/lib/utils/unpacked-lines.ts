import { unpackPoints } from '../../../../src/git/graph-paths';

/**
 * The points of the lines on screen. Those that stay there on a scroll aren't
 * unpacked again: a wide history has hundreds side by side, with a thousand
 * points and more in each.
 */
export function createUnpackedLines() {
  let lines: readonly string[] = [];
  let known = new Map<number, number[]>();
  return (packed: readonly string[], shown: readonly number[]): ReadonlyMap<number, number[]> => {
    const before = packed === lines ? known : null;
    lines = packed;
    known = new Map(shown.map(i => [i, before?.get(i) ?? unpackPoints(packed[i])]));
    return known;
  };
}
