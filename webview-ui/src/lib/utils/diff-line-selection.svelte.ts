import { changedLineIndices, rangeSet, selectedLinesText } from '../diff-hunk-lines';
import type { DiffData } from '../types';

/** Whole lines selected by dragging over the inline gutter, in one hunk at a time. */
export class DiffLineSelection {
  /** `indices` holds every line index the drag has covered, context included. */
  private range = $state.raw<{ hunkIdx: number; anchor: number; indices: Set<number> } | null>(null);
  // Not reactive: nothing is drawn from it.
  private dragging = false;

  /** The selected line indices that are actually reversible (+/- lines), sorted. */
  readonly changed: number[] = $derived.by(() => {
    const hunk = this.range && this.diff().hunks[this.range.hunkIdx];
    return hunk && this.range ? changedLineIndices(hunk, this.range.indices) : [];
  });

  constructor(
    private readonly diff: () => DiffData,
    private readonly selectable: (hunkIdx: number) => boolean,
  ) {}

  /** The hunk the selection is in. */
  get hunkIdx(): number | null {
    return this.range?.hunkIdx ?? null;
  }

  get size(): number {
    return this.range?.indices.size ?? 0;
  }

  has(hunkIdx: number, lineIndex: number): boolean {
    return this.range?.hunkIdx === hunkIdx && this.range.indices.has(lineIndex);
  }

  /** Whether a hunk has selected lines that can be reversed. */
  hasChangesIn(hunkIdx: number): boolean {
    return this.range?.hunkIdx === hunkIdx && this.changed.length > 0;
  }

  /** Every selected line's text (context included), for "Copy Lines". */
  text(): string {
    const hunk = this.range && this.diff().hunks[this.range.hunkIdx];
    return hunk && this.range ? selectedLinesText(hunk, this.range.indices) : '';
  }

  clear(): void {
    this.range = null;
  }

  start(e: MouseEvent, hunkIdx: number, lineIndex: number): void {
    if (e.button !== 0) return; // right/middle-click must not reset an active selection
    if (!this.selectable(hunkIdx)) return;
    e.preventDefault(); // suppress native text-selection beginning in the gutter
    if (e.shiftKey && this.range && this.range.hunkIdx === hunkIdx) {
      this.range = { ...this.range, indices: rangeSet(this.range.anchor, lineIndex) };
      return;
    }
    // Plain click on a line already in the selection → deselect.
    if (this.range && this.range.hunkIdx === hunkIdx && this.range.indices.has(lineIndex)) {
      this.range = null;
      return;
    }
    this.range = { hunkIdx, anchor: lineIndex, indices: rangeSet(lineIndex, lineIndex) };
    this.dragging = true;
    window.addEventListener('mouseup', () => { this.dragging = false; }, { once: true });
  }

  extend(hunkIdx: number, lineIndex: number): void {
    if (this.dragging && this.range && this.range.hunkIdx === hunkIdx) {
      this.range = { ...this.range, indices: rangeSet(this.range.anchor, lineIndex) };
    }
  }
}
