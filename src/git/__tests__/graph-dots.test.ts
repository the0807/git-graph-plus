import { describe, it, expect } from 'vitest';
import { dotAt, packDots } from '../graph-dots';
import type { GraphDotData } from '../types';

describe('packDots', () => {
  it('gives every dot back, with only the marks it has', () => {
    const dots: GraphDotData[] = [
      { center: { x: 10, y: 0.5 }, color: 0, colorOverride: '#abc', type: 'head', pinned: true },
      { center: { x: 22, y: 1.5 }, color: 3, colorOverride: undefined, type: 'default' },
      { center: { x: 10, y: 2.5 }, color: 1, type: 'merge', fold: 'collapsed', unreachable: true },
      { center: { x: 10, y: 3.5 }, color: 1, type: 'default', uncommitted: true },
    ];
    const packed = JSON.parse(JSON.stringify(packDots(dots))) as ReturnType<typeof packDots>;
    expect(Object.keys(packed.marks)).toEqual(['0', '2', '3']);
    expect(dots.map((_, row) => dotAt(packed, row))).toEqual(dots);
    expect([dotAt(packed, -1), dotAt(packed, 4)]).toEqual([undefined, undefined]);
  });
});
