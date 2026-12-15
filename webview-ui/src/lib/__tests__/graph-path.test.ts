import { describe, it, expect } from 'vitest';
import { buildPathD } from '../graph-path';

const pts = (...p: Array<[number, number]>) => p.map(([x, y]) => ({ x, y }));

describe('buildPathD', () => {
  it('needs two points', () => {
    expect(buildPathD(pts([0, 0]), 'rounded', 10, 30)).toBe('');
  });

  it('draws a straight segment within one lane', () => {
    expect(buildPathD(pts([1, 0], [1, 2]), 'rounded', 10, 30)).toBe('M 10 0 L 10 60');
  });

  it('curves right with a quadratic bezier in the rounded style', () => {
    expect(buildPathD(pts([0, 0], [1, 1]), 'rounded', 10, 30)).toBe('M 0 0 Q 10 0, 10 30');
  });

  it('turns right with an elbow in the angular style', () => {
    expect(buildPathD(pts([0, 0], [1, 1]), 'angular', 10, 30)).toBe('M 0 0 L 10 0 L 10 30');
  });

  it('steps left mid-path and turns left at the end', () => {
    expect(buildPathD(pts([2, 0], [1, 2], [0, 3]), 'angular', 10, 30))
      .toBe('M 20 0 L 20 30 L 10 30 L 10 60 L 10 90 L 0 90');
  });
});
