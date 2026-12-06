import { describe, it, expect } from 'vitest';
import { pairSideBySide, sideSegments } from '../sideBySide';

type T = 'context' | 'add' | 'delete';
const lines = (...types: T[]) => types.map((type) => ({ type }));

describe('pairSideBySide', () => {
  it('puts a context line on both sides of one row', () => {
    expect(pairSideBySide(lines('context'))).toEqual([{ left: 0, right: 0 }]);
  });

  it('pairs a modified line (delete + add) on the same row, like VS Code', () => {
    expect(pairSideBySide(lines('context', 'delete', 'add', 'context'))).toEqual([
      { left: 0, right: 0 },
      { left: 1, right: 2 },
      { left: 3, right: 3 },
    ]);
  });

  it('pads the shorter side of a change block with filler rows', () => {
    // 1 deleted line replaced by 3 added lines
    expect(pairSideBySide(lines('delete', 'add', 'add', 'add'))).toEqual([
      { left: 0, right: 1 },
      { left: null, right: 2 },
      { left: null, right: 3 },
    ]);
    // 2 deleted lines replaced by 1
    expect(pairSideBySide(lines('delete', 'delete', 'add'))).toEqual([
      { left: 0, right: 2 },
      { left: 1, right: null },
    ]);
  });

  it('handles pure additions and pure deletions', () => {
    expect(pairSideBySide(lines('add', 'add'))).toEqual([{ left: null, right: 0 }, { left: null, right: 1 }]);
    expect(pairSideBySide(lines('delete'))).toEqual([{ left: 0, right: null }]);
  });

  it('keeps separate change blocks apart', () => {
    expect(pairSideBySide(lines('delete', 'context', 'add'))).toEqual([
      { left: 0, right: null },
      { left: 1, right: 1 },
      { left: null, right: 2 },
    ]);
  });

  it('pairs adds that come before deletes within one block too', () => {
    expect(pairSideBySide(lines('add', 'delete'))).toEqual([{ left: 1, right: 0 }]);
  });

  it('returns no rows for an empty hunk', () => {
    expect(pairSideBySide([])).toEqual([]);
  });
});

describe('sideSegments', () => {
  const rows = [
    { left: 0, right: 0 },
    { left: null, right: 1 },
    { left: null, right: 2 },
    { left: 3, right: null },
    { left: 4, right: 4 },
  ];

  it('merges consecutive filler rows into one block so the hatching is continuous', () => {
    expect(sideSegments(rows, 'left')).toEqual([
      { kind: 'line', index: 0 },
      { kind: 'filler', rows: 2 },
      { kind: 'line', index: 3 },
      { kind: 'line', index: 4 },
    ]);
  });

  it('keeps one segment per line and counts every row on the other side', () => {
    expect(sideSegments(rows, 'right')).toEqual([
      { kind: 'line', index: 0 },
      { kind: 'line', index: 1 },
      { kind: 'line', index: 2 },
      { kind: 'filler', rows: 1 },
      { kind: 'line', index: 4 },
    ]);
  });

  it('returns nothing for no rows', () => {
    expect(sideSegments([], 'left')).toEqual([]);
  });
});
