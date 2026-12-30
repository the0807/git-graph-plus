import type { GraphStyle } from './types';

/**
 * Build an SVG path `d` string from SourceGit Path points (lane, row units).
 * Rounded (default) exactly mirrors SourceGit's DrawCurves rendering (Q/C
 * beziers); angular draws straight lines with right-angled elbows.
 * `first` and `last` cut it to those points, each segment drawn as in the whole.
 */
export function buildPathD(
  points: Array<{ x: number; y: number }>,
  style: GraphStyle,
  xScale: number,
  rowHeight: number,
  first = 0,
  last = points.length - 1,
): string {
  if (last <= first) return '';

  const parts: string[] = [];
  let prev = { x: points[first].x * xScale, y: points[first].y * rowHeight };
  parts.push(`M ${prev.x} ${prev.y}`);

  for (let i = first + 1; i <= last; i++) {
    const cur = { x: points[i].x * xScale, y: points[i].y * rowHeight };

    if (style === 'angular') {
      // Elbows sit where the rounded curves bend, so both styles trace the
      // same route: right turns at the start row, a final left turn at the
      // end row (vertical first, so it never runs along the target lane's
      // line), and a mid-path lane shift as a step between the two rows.
      if (cur.x > prev.x) {
        parts.push(`L ${cur.x} ${prev.y} L ${cur.x} ${cur.y}`);
      } else if (cur.x < prev.x) {
        if (i < points.length - 1) {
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
      if (i < points.length - 1) {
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
function firstPoint(points: ReadonlyArray<{ y: number }>, passes: (y: number) => boolean): number {
  let lo = 0, hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (passes(points[mid].y)) hi = mid; else lo = mid + 1;
  }
  return lo;
}

/** The points of a path between which it is in rows [from, to], or null when it isn't. */
export function pointsInRows(points: ReadonlyArray<{ y: number }>, from: number, to: number): { first: number; last: number } | null {
  if (points.length < 2 || points[0].y > to || points[points.length - 1].y < from) return null;
  return {
    first: Math.max(0, firstPoint(points, y => y >= from) - 1),
    last: Math.min(points.length - 1, firstPoint(points, y => y > to)),
  };
}
