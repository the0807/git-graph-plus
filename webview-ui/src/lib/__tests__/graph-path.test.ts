import { describe, it, expect } from 'vitest';
import { buildPathD, pointsInRows } from '../graph-path';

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

describe('pointsInRows', () => {
  const path = pts([3, 0], [3, 10], [2, 11], [2, 40], [1, 41], [1, 90], [0, 91]);

  it.each([
    ['the segments that touch the rows', 20, 30, { first: 2, last: 3 }],
    ['the bends at their edges', 10, 41, { first: 0, last: 5 }],
    ['the start', 0, 5, { first: 0, last: 1 }],
    ['the end', 90, 200, { first: 4, last: 6 }],
    ['the whole path', 0, 91, { first: 0, last: 6 }],
  ])('gives %s', (_name, from, to, cut) => {
    expect(pointsInRows(path, from, to)).toEqual(cut);
  });

  it('gives nothing for rows the path is not in', () => {
    expect(pointsInRows(path, 92, 100)).toBeNull();
    expect(pointsInRows(pts([0, 50], [0, 60]), 0, 40)).toBeNull();
  });

  it.each(['rounded', 'angular'] as const)('draws the cut as a part of the whole line (%s)', style => {
    const whole = buildPathD(path, style, 10, 30);
    for (let from = 0; from < 91; from += 7) {
      const { first, last } = pointsInRows(path, from, from + 9)!;
      const part = buildPathD(path, style, 10, 30, first, last);
      expect(whole).toContain(part.replace(/^M \S+ \S+ /, ''));
    }
  });
});
