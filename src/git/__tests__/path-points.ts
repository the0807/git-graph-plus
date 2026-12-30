import type { GraphPathData } from '../types';

/** The points of a graph path, which holds them as x and y in turn. */
export function pointsOf({ points }: GraphPathData): Array<{ x: number; y: number }> {
  return Array.from({ length: points.length / 2 }, (_, i) => ({ x: points[i * 2], y: points[i * 2 + 1] }));
}
