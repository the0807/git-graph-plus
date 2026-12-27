import { changedLineIndices, rangeSet, selectedLinesText } from '../diff-hunk-lines';
import type { DiffData } from '../types';

/** The pane of the side-by-side view a line is selected in; none inline. */
export type DiffSide = 'left' | 'right';

interface Selected {
  hunkIdx: number;
  side: DiffSide | undefined;
  /** Where the range that is being selected starts. */
  anchor: number;
  /** Every selected line index, context included. */
  indices: Set<number>;
  /** Those the range is added to. */
  kept: ReadonlySet<number>;
}

/** Whole lines selected by dragging from their line number, in one hunk at a time. */
export class DiffLineSelection {
  private range = $state.raw<Selected | null>(null);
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

  /** The button went down on a line number: select the line, with Shift up to
   *  it, or with Ctrl/Cmd add it or take it away. */
  start(e: MouseEvent, hunkIdx: number, lineIndex: number, side?: DiffSide): void {
    // Right-click must not reset a selection; on a Mac Ctrl+click is one.
    if (e.button !== 0 || (e.ctrlKey && navigator.platform.startsWith('Mac'))) return;
    if (!this.selectable(hunkIdx)) return;
    e.preventDefault(); // suppress native text-selection beginning in the gutter
    const old = this.range?.hunkIdx === hunkIdx ? this.range : null;
    if (e.shiftKey && old) {
      this.select({ ...old, side }, lineIndex);
    } else if ((e.ctrlKey || e.metaKey) && old) {
      if (old.indices.has(lineIndex)) {
        const indices = new Set(old.indices);
        indices.delete(lineIndex);
        this.range = indices.size > 0 ? { ...old, side, anchor: lineIndex, indices, kept: indices } : null;
        return;
      }
      this.select({ hunkIdx, side, anchor: lineIndex, kept: old.indices }, lineIndex);
    } else if (old?.indices.size === 1 && old.indices.has(lineIndex)) {
      this.range = null;
      return;
    } else {
      this.select({ hunkIdx, side, anchor: lineIndex, kept: new Set() }, lineIndex);
    }
    this.dragging = true;
    window.addEventListener('mouseup', () => { this.dragging = false; }, { once: true });
  }

  /** The pointer came to a line, on its number or its text. */
  extend(hunkIdx: number, lineIndex: number): void {
    if (this.dragging && this.range?.hunkIdx === hunkIdx) this.select(this.range, lineIndex);
  }

  /** Select from the anchor to `end`: the lines that are in the same pane. */
  private select(from: Omit<Selected, 'indices'>, end: number): void {
    const { hunkIdx, side, anchor, kept } = from;
    const { lines } = this.diff().hunks[hunkIdx];
    const other = side === 'left' ? 'add' : side === 'right' ? 'delete' : null;
    const range = [...rangeSet(anchor, end)].filter(i => lines[i].type !== other);
    this.range = { hunkIdx, side, anchor, kept, indices: new Set([...kept, ...range]) };
  }
}
