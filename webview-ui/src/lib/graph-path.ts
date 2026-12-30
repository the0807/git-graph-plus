import type { GraphStyle } from './types';

/**
 * Build an SVG path `d` string from SourceGit Path points (lane, row units; x
 * and y of each in turn).
 * Rounded (default) exactly mirrors SourceGit's DrawCurves rendering (Q/C
 * beziers); angular draws straight lines with right-angled elbows.
 * `first` and `last` cut it to those points, each segment drawn as in the whole.
 */
export function buildPathD(
  points: readonly number[],
  style: GraphStyle,
  xScale: number,
  rowHeight: number,
  first = 0,
  last = points.length / 2 - 1,
): string {
  if (last <= first) return '';
  const end = points.length / 2 - 1;

  const parts: string[] = [];
  let prev = { x: points[first * 2] * xScale, y: points[first * 2 + 1] * rowHeight };
  parts.push(`M ${prev.x} ${prev.y}`);

  for (let i = first + 1; i <= last; i++) {
    const cur = { x: points[i * 2] * xScale, y: points[i * 2 + 1] * rowHeight };

    if (style === 'angular') {
      // Elbows sit where the rounded curves bend, so both styles trace the
      // same route: right turns at the start row, a final left turn at the
      // end row (vertical first, so it never runs along the target lane's
      // line), and a mid-path lane shift as a step between the two rows.
      if (cur.x > prev.x) {
        parts.push(`L ${cur.x} ${prev.y} L ${cur.x} ${cur.y}`);
      } else if (cur.x < prev.x) {
        if (i < end) {
          const midY = (prev.y + cur.y) / 2;
          parts.push(`L ${prev.x} ${midY} L ${cur.x} ${midY} L ${cur.x} ${cur.y}`);
        } else {
          parts.push(`L ${prev.x} ${cur.y} L ${cur.x} ${cur.y}`);
        }
      } else {
        // Same X: straight line
        parts.push(`L ${cur.x} ${cur.y}`);
      }
    } else if (cur.x > prev.x) {
      // Going right: QuadraticBezier with control at (cur.x, prev.y)
      parts.push(`Q ${cur.x} ${prev.y}, ${cur.x} ${cur.y}`);
    } else if (cur.x < prev.x) {
      if (i < end) {
        // Middle: CubicBezier S-curve
        const midY = (prev.y + cur.y) / 2;
        const bend = rowHeight * 4 / 30;
        parts.push(`C ${prev.x} ${midY + bend}, ${cur.x} ${midY - bend}, ${cur.x} ${cur.y}`);
      } else {
        // Last: QuadraticBezier with control at (prev.x, cur.y)
        parts.push(`Q ${prev.x} ${cur.y}, ${cur.x} ${cur.y}`);
      }
    } else {
      // Same X: straight line
      parts.push(`L ${cur.x} ${cur.y}`);
    }

    prev = cur;
  }

  return parts.join(' ');
}

/** The first of `points`, which go down the graph, that `passes`; their number when none does. */
function firstPoint(points: readonly number[], passes: (y: number) => boolean): number {
  let lo = 0, hi = points.length / 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (passes(points[mid * 2 + 1])) hi = mid; else lo = mid + 1;
  }
  return lo;
}

/** The points of a path between which it is in rows [from, to], or null when it isn't. */
export function pointsInRows(points: readonly number[], from: number, to: number): { first: number; last: number } | null {
  if (points.length < 4 || points[1] > to || points[points.length - 1] < from) return null;
  return {
    first: Math.max(0, firstPoint(points, y => y >= from) - 1),
    last: Math.min(points.length / 2 - 1, firstPoint(points, y => y > to)),
  };
}
