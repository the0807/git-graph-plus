import type { GraphStyle } from './types';

/**
 * Build an SVG path `d` string from SourceGit Path points (lane, row units).
 * Rounded (default) exactly mirrors SourceGit's DrawCurves rendering (Q/C
 * beziers); angular draws straight lines with right-angled elbows.
 */
export function buildPathD(
  points: Array<{ x: number; y: number }>,
  style: GraphStyle,
  xScale: number,
  rowHeight: number,
): string {
  if (points.length < 2) return '';

  const parts: string[] = [];
  let last = { x: points[0].x * xScale, y: points[0].y * rowHeight };
  parts.push(`M ${last.x} ${last.y}`);

  for (let i = 1; i < points.length; i++) {
    const cur = { x: points[i].x * xScale, y: points[i].y * rowHeight };

    if (style === 'angular') {
      // Elbows sit where the rounded curves bend, so both styles trace the
      // same route: right turns at the start row, a final left turn at the
      // end row (vertical first, so it never runs along the target lane's
      // line), and a mid-path lane shift as a step between the two rows.
      if (cur.x > last.x) {
        parts.push(`L ${cur.x} ${last.y} L ${cur.x} ${cur.y}`);
      } else if (cur.x < last.x) {
        if (i < points.length - 1) {
          const midY = (last.y + cur.y) / 2;
          parts.push(`L ${last.x} ${midY} L ${cur.x} ${midY} L ${cur.x} ${cur.y}`);
        } else {
          parts.push(`L ${last.x} ${cur.y} L ${cur.x} ${cur.y}`);
        }
      } else {
        // Same X: straight line
        parts.push(`L ${cur.x} ${cur.y}`);
      }
    } else if (cur.x > last.x) {
      // Going right: QuadraticBezier with control at (cur.x, last.y)
      parts.push(`Q ${cur.x} ${last.y}, ${cur.x} ${cur.y}`);
    } else if (cur.x < last.x) {
      if (i < points.length - 1) {
        // Middle: CubicBezier S-curve
        const midY = (last.y + cur.y) / 2;
        const bend = rowHeight * 4 / 30;
        parts.push(`C ${last.x} ${midY + bend}, ${cur.x} ${midY - bend}, ${cur.x} ${cur.y}`);
      } else {
        // Last: QuadraticBezier with control at (last.x, cur.y)
        parts.push(`Q ${last.x} ${cur.y}, ${cur.x} ${cur.y}`);
      }
    } else {
      // Same X: straight line
      parts.push(`L ${cur.x} ${cur.y}`);
    }

    last = cur;
  }

  return parts.join(' ');
}
