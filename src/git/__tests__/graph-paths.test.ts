import { describe, it, expect } from 'vitest';
import { buildFullGraph } from '../git-graph-builder';
import { packPaths, unpackPoints, type GraphPaths } from '../graph-paths';
import type { Commit, GraphPathData } from '../types';

function unpack({ points, color, marks }: GraphPaths): GraphPathData[] {
  return points.split(' ').map((line, i) => ({ points: unpackPoints(line), color: color[i], ...marks[i] }));
}

describe('packPaths', () => {
  it('gives every line back, with its rows and marks', () => {
    const paths: GraphPathData[] = [
      { points: [-2, 0.5, -2, 120_000.5], color: 0 },
      { points: [2242 * 12 - 2, 7, 10, 7.5, 10, 8], color: 3, colorOverride: '#abc' },
      { points: [10, 1, 22, 2.5], color: 1, unreachable: true },
    ];
    const packed = JSON.parse(JSON.stringify(packPaths(paths))) as GraphPaths;
    expect(unpack(packed)).toEqual(paths);
    expect([packed.from, packed.to]).toEqual([[0.5, 7, 1], [120_000.5, 8, 2.5]]);
    expect(Object.keys(packed.marks)).toEqual(['1', '2']);
    expect(packPaths([])).toEqual({ points: '', from: [], to: [], color: [], marks: {} });
  });

  it('fits every place the graph builder puts a line in', () => {
    // Many branches side by side that end at different rows, so that the others move over.
    const person = { name: '', email: '', date: '' };
    const n = 600;
    const commits = Array.from({ length: n }, (_, i): Commit => ({
      hash: `h${i}`, abbreviatedHash: '', author: person, committer: person, subject: '', body: '', refs: [],
      parents: [i + 1 + (i * 7919) % 60, ...(i % 3 === 0 ? [i + 1 + (i * 104729) % 200] : [])].filter(p => p < n).map(p => `h${p}`),
      ...(i % 11 === 0 && { unreachable: true }),
    }));
    for (const pinnedBranches of [undefined, [['refs/heads/x', undefined] as [string, undefined]]]) {
      const { paths } = buildFullGraph(commits, undefined, { pinnedBranches });
      expect(paths.length).toBeGreaterThan(100);
      expect(unpack(packPaths(paths)).map(p => p.points)).toEqual(paths.map(p => p.points));
    }
  });
});
