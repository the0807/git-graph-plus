import { describe, it, expect } from 'vitest';
import { createRowIndex } from '../row-index';

const list = (...hashes: string[]) => hashes.map(hash => ({ hash }));

describe('createRowIndex', () => {
  it('gives the row of each commit', () => {
    expect([...createRowIndex()(list('a', 'b'))]).toEqual([['a', 0], ['b', 1]]);
  });

  it('keeps its map while no row moves', () => {
    const rowsOf = createRowIndex();
    const rows = rowsOf(list('a', 'b', 'c'));
    expect(rowsOf(list('a', 'b', 'c'))).toBe(rows);
  });

  it('makes a new one when a row moves, comes or goes', () => {
    const rowsOf = createRowIndex();
    rowsOf(list('a', 'b', 'c'));
    expect([...rowsOf(list('a', 'c', 'b'))]).toEqual([['a', 0], ['c', 1], ['b', 2]]);
    expect([...rowsOf(list('a', 'c'))]).toEqual([['a', 0], ['c', 1]]);
    expect([...rowsOf([])]).toEqual([]);
  });
});
