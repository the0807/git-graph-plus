import { describe, expect, it } from 'vitest';
import { rowShift } from '../row-shift';

const shift = (before: string, row: number, after: string) =>
  rowShift([...before].map(hash => ({ hash })), row, hash => (after.includes(hash) ? after.indexOf(hash) : undefined));

describe('rowShift', () => {
  it.each([
    ['rows added above', 'abcd', 2, 'xyabcd', 2],
    ['rows removed above', 'abcd', 2, 'cd', -2],
    ['rows added below', 'abcd', 1, 'abxycd', 0],
    ['the row gone: the next one still there', 'abcd', 1, 'xad', -1],
    ['the row and all below gone: the one above', 'abcd', 2, 'xab', 1],
    ['another repository', 'abcd', 2, 'xy', null],
    ['a row past the end', 'ab', 5, 'xab', 1],
  ])('%s', (_name, before, row, after, expected) => {
    expect(shift(before, row, after)).toBe(expected);
  });
});
