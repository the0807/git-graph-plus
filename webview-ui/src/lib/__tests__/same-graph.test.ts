import { describe, expect, it } from 'vitest';
import { makeCommit } from '../../__tests__/commit-fixture';
import { sameGraph } from '../same-graph';

const graph = () => ({
  commits: [makeCommit('a', { refs: [{ type: 'branch' as const, name: 'main' }] }), makeCommit('b')],
  dots: [0, 1].map(y => ({ center: { x: 1, y }, color: 0, type: 'default' as const })),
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
      g => { g.dots[1].center.x = 2; },
      g => { g.dots[1].color = 3; },
      g => Object.assign(g.dots[1], { fold: 'collapsed' }),
      g => { g.commitLeftMargin[1] = 2; },
    ];
    for (const change of changes) {
      const next = graph();
      change(next);
      expect(sameGraph(graph(), next), change.toString()).toBe(false);
    }
  });
});
