import { describe, expect, it } from 'vitest';
import { headOf, LogPlaces, logRows } from '../log-rows';
import { wrapLine } from '../log-wrap';

const text = (count: number) => Array.from({ length: count }, () => 'x');
const short = (rows: ReturnType<typeof logRows>) => rows.map(({ line }) => (line < 0 ? `s${headOf(line)}` : line));

describe('logRows', () => {
  it('has a head before each step and leaves out the lines of folded ones', () => {
    const starts = [null, 2, null, 4];
    expect(short(logRows(text(6), starts, new Set(), null))).toEqual([0, 1, 's0', 's1', 2, 3, 's2', 's3', 4, 5]);
    expect(short(logRows(text(6), starts, new Set([1]), null))).toEqual([0, 1, 's0', 's1', 's2', 's3', 4, 5]);
    expect(short(logRows(text(6), [0, null], new Set([0]), null))).toEqual(['s0', 's1']);
    expect(short(logRows(text(2), [], new Set(), null))).toEqual([0, 1]);
    expect(short(logRows([], [null, null], new Set(), null))).toEqual(['s0', 's1']);
  });

  it('has a row for each piece of a line that wraps', () => {
    expect(logRows(['abcdefghij', ''], [], new Set(), 8)).toEqual([{ line: 0, start: 0, end: 8 }, { line: 0, start: 8, end: 10 }, { line: 1, start: 0, end: 0 }]);
  });
});

describe('wrapLine', () => {
  const pieces = (text: string, cols: number) => wrapLine(text, cols).map(({ start, end }) => text.slice(start, end));
  it('cuts where the columns end, and never within a letter', () => {
    expect(pieces('가나다라마', 8)).toEqual(['가나다라', '마']);
    expect(pieces('abcdefg👩‍💻h', 8)).toEqual(['abcdefg', '👩‍💻h']);
    expect(pieces('a\tb\tc', 8)).toEqual(['a\t', 'b\t', 'c']);
    expect(pieces('', 8)).toEqual(['']);
    expect(pieces('x'.repeat(16), 8)).toEqual(['x'.repeat(8), 'x'.repeat(8)]);
    expect(pieces('abc', 0)).toEqual(['abc']);
  });
});

describe('LogPlaces', () => {
  it('knows where each row is, heads being higher', () => {
    // s0, 0, 1, s1, 2
    const places = new LogPlaces(logRows(text(3), [0, 2], new Set(), null), 20, 32);
    expect([0, 1, 2, 3, 4, 5].map(row => places.top(row))).toEqual([0, 32, 52, 72, 104, 124]);
    expect(places.height).toBe(124);
    expect([0, 31, 32, 71, 72, 103, 104, 999].map(y => places.at(y))).toEqual([0, 0, 1, 2, 3, 3, 4, 4]);
    expect([0, 1, 60, 72, 73].map(y => places.headBefore(y))).toEqual([null, 0, 0, null, 1]);
    expect([places.rowOf(2), places.rowOf(headOf(1))]).toEqual([4, 3]);
    expect(new LogPlaces([], 20, 32).at(5)).toBe(0);
  });
});
