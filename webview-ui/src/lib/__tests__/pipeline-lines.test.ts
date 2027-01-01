import { describe, expect, it } from 'vitest';
import { buildJobGraph } from '../../../../src/pipelines/job-graph';
import { WORKFLOW_RUNS, workflowRun } from '../../../../src/pipelines/__tests__/workflow-runs';
import { layoutJobs } from '../pipeline-layout';
import { diagramLines, type CardBox } from '../pipeline-lines';

const GAP = 56;
/** A card 200 wide and 36 high. */
const box = (id: string, column: number, top: number): CardBox => ({ id, column, left: column * 256, right: column * 256 + 200, top, bottom: top + 36, port: top + 18 });
const edge = (from: string, to: string) => ({ from, to });
const path = (boxes: CardBox[], from: string, to: string) => diagramLines(boxes, [edge(from, to)], GAP).lines[0].d;
/** The points a path goes through, corners cut off. */
const points = (d: string) => [...d.matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);

describe('diagramLines', () => {
  it('goes straight to a card at the same height', () => {
    expect(path([box('a', 0, 0), box('b', 1, 0)], 'a', 'b')).toBe('M200 18L256 18');
  });

  it('turns in the middle of the gap, with round corners', () => {
    expect(path([box('a', 0, 0), box('b', 1, 100)], 'a', 'b')).toBe('M200 18L214 18Q228 18 228 32L228 104Q228 118 242 118L256 118');
    expect(path([box('a', 0, 0), box('b', 1, 10)], 'a', 'b')).toBe('M200 18L214 18Q228 18 228 23L228 23Q228 28 242 28L256 28');
  });

  it('goes on behind the cards between, past the ports of those it has nothing to do with', () => {
    const ends = [box('a', 0, 0), box('z', 2, 100)];
    const across = (...between: number[]) => points(path([...ends, ...between.map((top, i) => box(`m${i}`, 1, top))], 'a', 'z'));
    /** The height at which it passes the column between. */
    const height = (...between: number[]) => across(...between).find(([x]) => x >= 400)?.[1];
    expect(height(200)).toBe(18);
    expect(height(0)).toBe(50);
    expect(height(0, 32)).toBe(-14);
    expect(height(0, 32, -32)).toBe(66);
    expect(height(0, 32, -32, 48)).toBe(106);
  });

  it('has one node for each card with lines, where they come in', () => {
    const boxes = [box('a', 0, 0), box('b', 0, 100), box('one', 1, 0), box('many', 1, 100), box('skipped', 1, 200)];
    expect(diagramLines(boxes, [edge('a', 'one'), edge('a', 'many'), edge('b', 'many'), edge('a', 'skipped'), edge('b', 'skipped')], GAP).nodes).toEqual([
      { card: 'one', x: 256, y: 18 }, { card: 'many', x: 256, y: 118 }, { card: 'skipped', x: 256, y: 218 },
    ]);
  });

  it('leaves out a line whose card is not there', () => {
    expect(diagramLines([box('a', 0, 0)], [edge('a', 'z')], GAP)).toEqual({ lines: [], nodes: [] });
  });

  it('grows with the scale of the page', () => {
    const big = (b: CardBox): CardBox => ({ ...b, left: b.left * 2, right: b.right * 2, top: b.top * 2, bottom: b.bottom * 2, port: b.port * 2 });
    const boxes = [box('a', 0, 0), box('m', 1, 0), box('z', 2, 100)];
    const normal = points(diagramLines(boxes, [edge('a', 'z')], GAP).lines[0].d);
    expect(points(diagramLines(boxes.map(big), [edge('a', 'z')], GAP * 2, 2).lines[0].d)).toEqual(normal.map(([x, y]) => [x * 2, y * 2]));
  });

  it('comes out at no other card\'s port in real runs', () => {
    for (const name of WORKFLOW_RUNS) {
      const run = workflowRun(name);
      const { columns, edges } = layoutJobs(run.jobs, buildJobGraph(run.workflow, run.jobs, true));
      const boxes = columns.flatMap((cards, column) => cards.map(({ id }, i) => box(id, column, i * 62)));
      const { lines } = diagramLines(boxes, edges, GAP);
      expect(lines, name).toHaveLength(edges.length);
      for (const { from, to, d } of lines) {
        const at = points(d);
        for (let i = 1; i < at.length; i++) {
          const [[x1, y1], [x2, y2]] = [at[i - 1], at[i]];
          if (y1 !== y2) continue;
          expect(boxes.filter(b => b.id !== from && b.id !== to && b.left >= x1 && b.left <= x2 && Math.abs(b.port - y1) < 12).map(b => b.id), `${name}: ${from} > ${to}`).toEqual([]);
        }
      }
    }
  });
});
