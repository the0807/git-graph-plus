import { describe, expect, it } from 'vitest';
import { buildFullGraph, type FullGraphData } from '../git-graph-builder';
import { pinnedLanes, type PinnedBranch } from '../pinned-lanes';
import type { Commit, Ref } from '../types';
import { UNCOMMITTED_HASH } from '../uncommitted';
import { commit as c } from './commit-fixture';
import { pointsOf } from './path-points';

const on = (...names: string[]): Ref[] => names.map(name => ({ type: 'branch', name }));
const MAIN = 'refs/heads/main';
const DEV = 'refs/heads/dev';
const ORIGIN = 'refs/remotes/origin/main';
const LANES = [10, 22, 34];

const pinnedLaneStarts = (commits: Commit[], pinned: PinnedBranch[]) => pinnedLanes(commits, pinned).starts;
const alone = (refs: string[]) => refs.map((ref): PinnedBranch => [ref]);
const layout = (commits: Commit[], pinned: string[]) => buildFullGraph(commits, undefined, { pinnedBranches: alone(pinned) });
function lanes(commits: Commit[], pinned: string[]): Record<string, number> {
  const { dots } = layout(commits, pinned);
  return Object.fromEntries(commits.map((x, i) => [x.hash, LANES.indexOf(dots[i].center.x)]));
}

type Point = { x: number; y: number };
/** Whether a rail goes through `p`, at one of its points or on a straight run. */
const through = (points: Point[], p: Point) => points.some((q, i) =>
  (q.x === p.x && q.y === p.y)
  || (i > 0 && q.x === p.x && points[i - 1].x === p.x && points[i - 1].y < p.y && p.y < q.y));

/** The parents, as `child>parent`, that no line leads to. */
function unconnected(commits: Commit[], graph: FullGraphData): string[] {
  const at = new Map(commits.map((x, i) => [x.hash, graph.dots[i].center]));
  const missing: string[] = [];
  for (const child of commits) {
    const from = at.get(child.hash)!;
    for (const parent of child.parents) {
      const to = at.get(parent);
      if (!to) continue;
      const rails = graph.paths.filter(p => through(pointsOf(p), to) && pointsOf(p)[0].y < to.y);
      const direct = rails.some(p => through(pointsOf(p), from));
      const linked = graph.links.some(l => l.start.x === from.x && l.start.y === from.y
        && rails.some(p => pointsOf(p)[0].y <= l.end.y && pointsOf(p).at(-1)!.y >= l.end.y));
      if (!direct && !linked) missing.push(`${child.hash}>${parent}`);
    }
  }
  return missing;
}

describe('pinned lanes', () => {
  // feat is newer than main, and forked at m1.
  const forked = () => [c('f2', ['f1'], on('feat')), c('f1', ['m1']), c('m2', ['m1'], on('main')), c('m1', ['m0']), c('m0')];

  it('keeps a pinned branch on the left, below a newer one too', () => {
    expect(lanes(forked(), [])).toMatchObject({ f2: 0, m2: 1, m1: 0 });
    expect(lanes(forked(), [MAIN])).toEqual({ f2: 1, f1: 1, m2: 0, m1: 0, m0: 0 });
  });

  it('draws nothing in the lane above the branch', () => {
    const { paths } = layout(forked(), [MAIN]);
    expect(Math.min(...paths.flatMap(pointsOf).filter(p => p.x === LANES[0]).map(p => p.y))).toBe(2.5);
  });

  it('puts several in the given order, and shared history in the first one\'s lane', () => {
    const commits = () => [c('f', ['d1'], on('feat')), c('d1', ['m1'], on('dev')), c('m2', ['m1'], on('main')), c('m1')];
    expect(lanes(commits(), [MAIN, DEV])).toEqual({ f: 2, d1: 1, m2: 0, m1: 0 });
    expect(lanes(commits(), [DEV, MAIN])).toEqual({ f: 2, d1: 0, m2: 1, m1: 0 });
  });

  it('draws a merge of a pinned branch above its tip down its lane', () => {
    const commits = [c('f2', ['f1', 'm2'], on('feat')), c('f1', ['m1']), c('m2', ['m1'], on('main')), c('m1')];
    const graph = layout(commits, [MAIN]);
    expect(lanes(commits, [MAIN])).toEqual({ f2: 1, f1: 1, m2: 0, m1: 0 });
    expect(unconnected(commits, graph)).toEqual([]);
  });

  it('puts the uncommitted changes in the lane of the branch they are on', () => {
    const commits = [c(UNCOMMITTED_HASH, ['m1']), c('f', ['m1'], on('feat')), c('m1', [], [{ type: 'head', name: 'main' }])];
    expect(lanes(commits, [MAIN])).toEqual({ [UNCOMMITTED_HASH]: 0, f: 1, m1: 0 });
  });

  it('draws a pinned branch of one commit without a parent', () => {
    const commits = [c('f', [], on('feat')), c('m', [], on('main'))];
    expect(lanes(commits, [MAIN])).toEqual({ f: 1, m: 0 });
  });

  it('tells a remote branch from the local one', () => {
    const commits = [c('m2', ['m1'], [{ type: 'remote-branch', remote: 'origin', name: 'main' }]), c('m1', [], on('main'))];
    expect(pinnedLaneStarts(commits, [[ORIGIN]])).toEqual(['m2']);
    expect(pinnedLaneStarts(commits, [[MAIN]])).toEqual(['m1']);
  });

  it('starts at whichever of a branch and its upstream is ahead, and puts them side by side once diverged', () => {
    const remote: Ref[] = [{ type: 'remote-branch', remote: 'origin', name: 'main' }];
    const behind = [c('r2', ['m1'], remote), c('m1', ['m0'], on('main')), c('m0')];
    expect(pinnedLaneStarts(behind, [[MAIN, ORIGIN]])).toEqual(['r2']);
    expect(pinnedLaneStarts(behind, [[ORIGIN, MAIN]])).toEqual(['r2']);
    const ahead = [c('m1', ['m0'], on('main')), c('m0', [], remote)];
    expect(pinnedLaneStarts(ahead, [[MAIN, ORIGIN]])).toEqual(['m1']);
    expect(pinnedLaneStarts(ahead, [[ORIGIN, MAIN]])).toEqual(['m1']);
    const diverged = [c('r1', ['m0'], remote), c('m1', ['m0'], on('main')), c('m0')];
    expect(pinnedLaneStarts(diverged, [[MAIN, ORIGIN]])).toEqual(['m1', 'r1']);
    expect(pinnedLaneStarts(diverged, [[ORIGIN, MAIN]])).toEqual(['r1', 'm1']);
  });

  it('marks a branch and its upstream once, or each where they diverged', () => {
    const remote: Ref[] = [{ type: 'remote-branch', remote: 'origin', name: 'main' }];
    const marks = (commits: Commit[], pinned: PinnedBranch[]) =>
      buildFullGraph(commits, undefined, { pinnedBranches: pinned }).dots.flatMap((d, i) => (d.pinned ? [commits[i].hash] : []));
    const ahead = [c(UNCOMMITTED_HASH, ['m1']), c('m1', ['m0'], on('main')), c('m0', [], remote)];
    expect(marks(ahead, [[MAIN, ORIGIN]])).toEqual(['m1']);
    expect(marks(ahead, [[ORIGIN, MAIN]])).toEqual(['m1']);
    const diverged = [c('r1', ['m0'], remote), c('m1', ['m0'], on('main')), c('m0')];
    expect(marks(diverged, [[MAIN, ORIGIN]])).toEqual(['r1', 'm1']);
    // On the lane of another pinned branch.
    expect(marks([c('m2', ['d1'], on('main')), c('d1', [], on('dev'))], alone([MAIN, DEV]))).toEqual(['m2', 'd1']);
    expect(marks(ahead, [])).toEqual([]);
  });

  it('gives no lane to a branch that is not loaded or lies on an earlier one', () => {
    const commits = [c('m2', ['m1'], on('main', 'same')), c('m1', [], on('dev'))];
    expect(pinnedLaneStarts(commits, alone(['refs/heads/gone', MAIN, DEV, 'refs/heads/same']))).toEqual(['m2']);
    expect(pinnedLaneStarts(commits, alone([DEV, MAIN]))).toEqual(['m1', 'm2']);
  });

  it('connects every commit to its parents in random histories', () => {
    let seed = 1;
    const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let round = 0; round < 600; round++) {
      const size = 4 + random(28);
      const commits: Commit[] = [];
      for (let i = 0; i < size; i++) {
        const parents = new Set<string>();
        const count = random(12) === 0 ? 0 : 1 + (random(3) === 0 ? 1 + random(2) : 0);
        // Some parents lie outside the loaded window.
        for (let k = 0; k < count; k++) parents.add(`c${i + 1 + random(6)}`);
        commits.push(c(`c${i}`, [...parents]));
      }
      const pinned = ['p0', 'p1', 'p2'].slice(0, random(4));
      for (const name of pinned) commits[random(size)].refs.push(...on(name));
      const refs = pinned.map(name => `refs/heads/${name}`);
      const graph = layout(commits, refs);
      expect(unconnected(commits, graph), `round ${round}`).toEqual([]);

      // The first pinned branch is one straight line, with nothing left of it.
      const index = new Map(commits.map((x, i) => [x.hash, i]));
      const [start] = pinnedLaneStarts(commits, alone(refs));
      const chain = new Set<number>();
      for (let i = index.get(start); i !== undefined; i = index.get(commits[i].parents[0])) chain.add(i);
      const last = Math.max(-1, ...chain);
      graph.dots.forEach((dot, i) => {
        if (chain.has(i)) expect(dot.center.x).toBe(LANES[0]);
        else if (i < last) expect(dot.center.x).toBeGreaterThan(LANES[0]);
      });
    }
  });
});
