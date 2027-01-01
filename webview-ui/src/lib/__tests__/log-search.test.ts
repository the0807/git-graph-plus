import { describe, expect, it } from 'vitest';
import { logParts } from '../log-parts';
import { findInLog, MAX_MATCHES } from '../log-search';

describe('findInLog', () => {
  it('finds a text whatever its case, as it is', () => {
    expect(findInLog(['An error', 'none', 'ERROR error'], 'error')).toEqual([{ line: 0, start: 3, end: 8 }, { line: 2, start: 0, end: 5 }, { line: 2, start: 6, end: 11 }]);
    expect(findInLog(['a.(b)[c]* \\', 'axxb'], 'a.(b)[c]* \\')).toHaveLength(1);
    expect(findInLog(['aaa'], 'aa')).toHaveLength(1);
    expect(findInLog(['a'], '')).toEqual([]);
    expect(findInLog(['a'], 'z')).toEqual([]);
  });

  it('stops at some point', () => {
    expect(findInLog(['a'.repeat(MAX_MATCHES * 2)], 'a')).toHaveLength(MAX_MATCHES);
  });
});

describe('logParts', () => {
  it('cuts a line at its colors and at what was found', () => {
    const found = { line: 0, start: 2, end: 5 };
    expect(logParts('abcdefgh', 0, 8, [[0, 1, 3, 2], [0, 6, 7, 32 + 64 + 11]], [found], found)).toEqual([
      { text: 'a', classes: '' }, { text: 'b', classes: 'c2' }, { text: 'c', classes: 'c2 match current-match' }, { text: 'de', classes: 'match current-match' },
      { text: 'f', classes: '' }, { text: 'g', classes: 'c11 bold dim' }, { text: 'h', classes: '' },
    ]);
    expect(logParts('abcdefgh', 4, 8, [[0, 1, 3, 2]], [found], null)).toEqual([{ text: 'e', classes: 'match' }, { text: 'fgh', classes: '' }]);
    expect(logParts('', 0, 0, [], [], null)).toEqual([]);
  });
});
