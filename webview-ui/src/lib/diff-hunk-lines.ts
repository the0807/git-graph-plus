import { t } from './i18n/index.svelte';
import type { DiffData } from './types';

type Hunk = DiffData['hunks'][number];

/** All indices from min(a, b) to max(a, b), inclusive. */
export function rangeSet(a: number, b: number): Set<number> {
  const out = new Set<number>();
  for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i);
  return out;
}

/** The selected lines that can be reversed (+/- lines, not context), sorted. */
export function changedLineIndices(hunk: Hunk, indices: Iterable<number>): number[] {
  return [...indices].filter(i => hunk.lines[i] && hunk.lines[i].type !== 'context').sort((a, b) => a - b);
}

/** The text of the selected lines (context included), in line order. */
export function selectedLinesText(hunk: Hunk, indices: Iterable<number>): string {
  return [...indices].sort((a, b) => a - b).map(i => hunk.lines[i]?.content ?? '').join('\n');
}

function lineRange(start: number, count: number): string {
  const end = start + Math.max(count, 1) - 1;
  return end > start ? `${start}-${end}` : `${start}`;
}

/**
 * The lines a hunk covers, for its label. Inline shows the new side (what the
 * file looks like after the change), or the old side for a pure deletion.
 * Side-by-side (`bothSides`) shows both ranges ("1-4 → 1-5") since its single
 * label spans both panes; an empty side (added or deleted file) is left out.
 */
export function hunkLineRange(hunk: Hunk, bothSides = false): string {
  const oldRange = lineRange(hunk.oldStart, hunk.oldLines);
  const newRange = lineRange(hunk.newStart, hunk.newLines);
  if (bothSides && hunk.oldLines > 0 && hunk.newLines > 0) return `${oldRange} → ${newRange}`;
  return hunk.newLines > 0 ? newRange : oldRange;
}

/** Friendly hunk header label, e.g. "Hunk 1: Lines 1-5" (see hunkLineRange). */
export function hunkLabel(hunk: DiffData['hunks'][number], hunkIdx: number, bothSides = false): string {
  return t('file.hunkLabel', { n: hunkIdx + 1, range: hunkLineRange(hunk, bothSides) });
}
