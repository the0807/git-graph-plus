import { describe, it, expect } from 'vitest';
import { changedLineIndices, hunkLineRange, rangeSet, selectedLinesText } from '../diff-hunk-lines';
import type { DiffData } from '../types';

type Hunk = DiffData['hunks'][number];

const hunk = (over: Partial<Hunk> = {}): Hunk => ({
  header: '@@',
  oldStart: 1, oldLines: 4, newStart: 1, newLines: 5,
  lines: [
    { type: 'context', content: 'a' },
    { type: 'delete', content: 'b' },
    { type: 'add', content: 'c' },
    { type: 'context', content: 'd' },
  ],
  ...over,
} as Hunk);

describe('rangeSet', () => {
  it('covers both ends, in either order', () => {
    expect([...rangeSet(3, 1)]).toEqual([1, 2, 3]);
  });
});

describe('changedLineIndices', () => {
  it('keeps only +/- lines, sorted', () => {
    expect(changedLineIndices(hunk(), new Set([3, 2, 0, 1, 9]))).toEqual([1, 2]);
  });
});

describe('selectedLinesText', () => {
  it('joins the lines in order, context included', () => {
    expect(selectedLinesText(hunk(), [3, 0, 2])).toBe('a\nc\nd');
  });
});

describe('hunkLineRange', () => {
  it('shows the new side inline, the old side for a deletion', () => {
    expect(hunkLineRange(hunk())).toBe('1-5');
    expect(hunkLineRange(hunk({ newStart: 0, newLines: 0, oldStart: 7, oldLines: 1 }))).toBe('7');
  });

  it('shows both sides side by side, unless one is empty', () => {
    expect(hunkLineRange(hunk(), true)).toBe('1-4 → 1-5');
    expect(hunkLineRange(hunk({ oldStart: 0, oldLines: 0 }), true)).toBe('1-5');
  });
});
