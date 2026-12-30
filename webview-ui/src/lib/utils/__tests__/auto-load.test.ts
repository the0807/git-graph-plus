import { describe, it, expect } from 'vitest';
import { AUTO_LOAD_THRESHOLD_PX, graphLoadDistance, isNearBottom, nextWindow } from '../auto-load';

describe('nextWindow', () => {
  it.each([[1, 201], [200, 400], [1000, 1500], [10_000, 15_000], [50_000, 55_000]])('grows %i to %i', (limit, next) => {
    expect(nextWindow(limit)).toBe(next);
  });

  it('gets far in few steps', () => {
    let steps = 0;
    for (let limit = 200; limit < 30_000; limit = nextWindow(limit)) steps++;
    expect(steps).toBeLessThan(15);
  });
});

describe('graphLoadDistance', () => {
  it.each([
    ['three views of a short graph', 900, 6000, 2700],
    ['a quarter of a longer one', 900, 20_000, 5000],
    ['and at most twenty views', 900, 300_000, 18_000],
    ['never less than for other lists', 40, 400, AUTO_LOAD_THRESHOLD_PX],
  ])('is %s', (_name, height, rows, distance) => {
    expect(graphLoadDistance(height, rows)).toBe(distance);
  });

  it('does not ask for more again as soon as a load has come', () => {
    const row = 30, height = 900;
    for (let limit = 400; limit < 100_000; limit = nextWindow(limit)) {
      const next = nextWindow(limit);
      const left = graphLoadDistance(height, limit * row) + (next - limit) * row;
      expect(left).toBeGreaterThan(graphLoadDistance(height, next * row));
    }
  });
});

describe('isNearBottom', () => {
  it('is false when the viewport is far from the bottom', () => {
    expect(isNearBottom(0, 300, 3000)).toBe(false);
  });

  it('is true at the exact bottom', () => {
    expect(isNearBottom(2700, 300, 3000)).toBe(true);
  });

  it('is true within the default threshold', () => {
    expect(isNearBottom(2700 - AUTO_LOAD_THRESHOLD_PX, 300, 3000)).toBe(true);
  });

  it('is false just beyond the default threshold', () => {
    expect(isNearBottom(2700 - AUTO_LOAD_THRESHOLD_PX - 1, 300, 3000)).toBe(false);
  });

  it('honours a caller-supplied threshold', () => {
    expect(isNearBottom(2700 - 100, 300, 3000, 50)).toBe(false);
    expect(isNearBottom(2700 - 50, 300, 3000, 50)).toBe(true);
  });

  it('treats content that fits the viewport as being at the bottom', () => {
    expect(isNearBottom(0, 800, 500)).toBe(true);
  });

  it('is false for non-finite measurements', () => {
    expect(isNearBottom(NaN, 300, 3000)).toBe(false);
    expect(isNearBottom(0, Infinity, 3000)).toBe(false);
    expect(isNearBottom(0, 300, NaN)).toBe(false);
  });
});
