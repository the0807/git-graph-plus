/** One side-by-side row: an index into the hunk's lines per side, or null for a filler. */
export interface SideBySideRow {
  left: number | null;
  right: number | null;
}

/**
 * Lays out a hunk for the side-by-side diff the way VS Code's diff editor does:
 * a context line sits on both sides; inside each run of changed lines the
 * deleted lines (left) and added lines (right) are paired row by row, and the
 * shorter side gets filler rows. A modified line therefore shows on one row
 * instead of a delete row and an add row.
 */
export function pairSideBySide(lines: ReadonlyArray<{ type: 'context' | 'add' | 'delete' }>): SideBySideRow[] {
  const rows: SideBySideRow[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].type === 'context') {
      rows.push({ left: i, right: i });
      i++;
      continue;
    }
    const deleted: number[] = [];
    const added: number[] = [];
    while (i < lines.length && lines[i].type !== 'context') {
      (lines[i].type === 'delete' ? deleted : added).push(i);
      i++;
    }
    for (let r = 0; r < Math.max(deleted.length, added.length); r++) {
      rows.push({ left: deleted[r] ?? null, right: added[r] ?? null });
    }
  }
  return rows;
}

export type SideSegment = { kind: 'line'; index: number } | { kind: 'filler'; rows: number };

/**
 * One pane's rows as render segments: each line on its own, and every run of
 * consecutive filler rows merged into one block, so the diagonal hatching is
 * drawn continuously across the run (as VS Code does) instead of restarting on
 * each row.
 */
export function sideSegments(rows: readonly SideBySideRow[], side: 'left' | 'right'): SideSegment[] {
  const out: SideSegment[] = [];
  for (const row of rows) {
    const index = row[side];
    if (index !== null) {
      out.push({ kind: 'line', index });
    } else {
      const last = out[out.length - 1];
      if (last?.kind === 'filler') last.rows++;
      else out.push({ kind: 'filler', rows: 1 });
    }
  }
  return out;
}
