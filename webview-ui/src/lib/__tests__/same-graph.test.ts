import { describe, expect, it } from 'vitest';
import { makeCommit } from '../../__tests__/commit-fixture';
import type { GraphDots } from '../../../../src/git/graph-dots';
import { sameGraph } from '../same-graph';

const graph = () => ({
  commits: [makeCommit('a', { refs: [{ type: 'branch' as const, name: 'main' }] }), makeCommit('b')],
  dots: { x: [1, 1], color: [0, 0], marks: {} } as GraphDots,
  commitLeftMargin: [1, 1],
});

describe('sameGraph', () => {
  it('sees no change in a log read again', () => {
    expect(sameGraph(graph(), graph())).toBe(true);
  });

  it('sees a commit, a badge, a lane, a color and a fold change', () => {
    const changes: Array<(g: ReturnType<typeof graph>) => unknown> = [
      g => g.commits.pop(),
      g => { g.commits[1] = makeCommit('c'); },
      g => { g.commits[0].refs = []; },
      g => { g.commits[0].refs[0].name = 'dev'; },
      g => { g.dots.x[1] = 2; },
      g => { g.dots.color[1] = 3; },
      g => { g.dots.marks[1] = { fold: 'collapsed' }; },
      g => { g.commitLeftMargin[1] = 2; },
    ];
    for (const change of changes) {
      const next = graph();
      change(next);
      expect(sameGraph(graph(), next), change.toString()).toBe(false);
    }
  });
});
