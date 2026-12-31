import { describe, expect, it } from 'vitest';
import { packPaths } from '../../../../../src/git/graph-paths';
import { createUnpackedLines } from '../unpacked-lines';

const packed = (...rows: number[]) => packPaths(rows.map(y => ({ points: [-2, y, 10, y + 1], color: 0 }))).points.split(' ');

describe('createUnpackedLines', () => {
  it('unpacks only the lines that come into view, and all of another graph', () => {
    const unpack = createUnpackedLines();
    const lines = packed(0, 1, 2);
    const first = unpack(lines, [0, 1]);
    const next = unpack(lines, [1, 2]);
    expect([...next]).toEqual([[1, [-2, 1, 10, 2]], [2, [-2, 2, 10, 3]]]);
    expect(next.get(1)).toBe(first.get(1));
    expect(unpack(packed(5, 6, 7), [1]).get(1)).toEqual([-2, 6, 10, 7]);
  });
});
