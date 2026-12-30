import { describe, it, expect } from 'vitest';
import { buildFullGraph } from '../git-graph-builder';
import { pointsOf } from './path-points';
import { DEFAULT_GRAPH_COLORS } from '../graph-colors';
import type { Commit } from '../types';
import { commit as makeCommit } from './commit-fixture';

describe('buildFullGraph layout', () => {
  it('returns no dots for no commits', () => {
    expect(buildFullGraph([]).dots).toEqual([]);
  });

  it('places linear history in one column', () => {
    const commits = [
      makeCommit('c3', ['c2']),
      makeCommit('c2', ['c1']),
      makeCommit('c1', []),
    ];

    const { dots } = buildFullGraph(commits);

    expect(dots).toHaveLength(3);
    expect(dots[0].center.x).toBe(dots[1].center.x);
    expect(dots[1].center.x).toBe(dots[2].center.x);
  });

  it('puts a merged branch in its own column', () => {
    const commits = [
      makeCommit('c4', ['c3', 'c2']),
      makeCommit('c3', ['c1']),
      makeCommit('c2', ['c1']),
      makeCommit('c1', []),
    ];

    const { dots } = buildFullGraph(commits);

    expect(dots).toHaveLength(4);
    expect(dots[0].type).toBe('merge');
    expect(dots[2].center.x).not.toBe(dots[1].center.x);
  });

  it('handles a root commit', () => {
    const { dots } = buildFullGraph([makeCommit('root', [])]);

    expect(dots).toHaveLength(1);
    expect(dots[0].center.x).toBeGreaterThanOrEqual(0);
  });

  it('handles an octopus merge', () => {
    const commits = [
      makeCommit('merge', ['p1', 'p2', 'p3']),
      makeCommit('p1', ['root']),
      makeCommit('p2', ['root']),
      makeCommit('p3', ['root']),
      makeCommit('root', []),
    ];

    const { dots } = buildFullGraph(commits);

    expect(dots).toHaveLength(5);
    expect(dots[0].type).toBe('merge');
    expect(new Set(dots.slice(1, 4).map(d => d.center.x)).size).toBe(3);
  });

  it('gives every dot a palette color index', () => {
    const { dots } = buildFullGraph([makeCommit('c2', ['c1']), makeCommit('c1', [])]);

    for (const d of dots) expect(Number.isInteger(d.color)).toBe(true);
  });
});

describe('buildFullGraph rails at a remote-branch tip', () => {
  it('starts one path at a remote-branch tip above its local branch', () => {
    const commits = [
      makeCommit('c3', ['c2'], [{ type: 'remote-branch', name: 'feature', remote: 'origin' }]),
      makeCommit('c2', ['c1'], [{ type: 'branch', name: 'feature' }]),
      makeCommit('c1', []),
    ];
    const graph = buildFullGraph(commits);
    expect(graph.dots[0].center).toBeDefined();
    const tipY = graph.dots[0].center.y;
    const pathsStartingAtTip = graph.paths.filter(p =>
      p.points.length > 0 && pointsOf(p)[0].y === tipY
    );
    expect(pathsStartingAtTip).toHaveLength(1);
  });

  it('opens a new path, not a link, for a merge parent no rail tracks yet', () => {
    const commits = [
      makeCommit('c4', ['c2', 'c3'], [{ type: 'remote-branch', name: 'main', remote: 'origin' }]),
      makeCommit('c3', ['c1']),
      makeCommit('c2', ['c1'], [{ type: 'branch', name: 'main' }]),
      makeCommit('c1', []),
    ];
    const graph = buildFullGraph(commits);
    const tipY = graph.dots[0].center.y;
    const linksFromTip = graph.links.filter(l => l.start.y === tipY);
    expect(linksFromTip).toHaveLength(0);
  });
});

describe('buildFullGraph merge-parent path reuse', () => {
  it('reuses existing path via link when merge parent is already tracked', () => {
    // Topology (newest first):
    //   N (parents [B])         — keeps B's path alive after the merge
    //   M (parents [A, B])      — merge; B is the secondary parent
    //   A (parents [X])
    //   B (parents [X])
    //   X (root)
    //
    // When M is processed, N has already inserted B's path into nextMap.
    // The builder should emit a LINK from M back to that existing path
    // instead of spawning a duplicate path for B.
    const commits = [
      makeCommit('N', ['B']),
      makeCommit('M', ['A', 'B']),
      makeCommit('A', ['X']),
      makeCommit('B', ['X']),
      makeCommit('X', []),
    ];
    const graph = buildFullGraph(commits);
    const mDot = graph.dots[1];
    const linksFromM = graph.links.filter(l =>
      l.start.x === mDot.center.x && l.start.y === mDot.center.y
    );
    // One link from M to B's already-tracked path.
    expect(linksFromM.length).toBeGreaterThanOrEqual(1);
    // The link must terminate at a different column than M (B's path is
    // a separate rail). A horizontal-only link would mean we created a
    // fresh path instead of pointing at the existing one.
    expect(linksFromM.some(l => l.end.x !== mDot.center.x)).toBe(true);
  });
});

describe('buildFullGraph color palette exhaustion', () => {
  it('recycles colors deterministically when palette is exhausted', () => {
    // An octopus merge with more parents than palette colors runs pickColor
    // out of free colors. Every assigned color stays within the palette, and
    // at least one repeats once it is exhausted.
    const parents = Array.from({ length: DEFAULT_GRAPH_COLORS.length + 2 }, (_, i) => `p${i + 1}`);
    const commits = [
      makeCommit('M', parents),
      ...parents.map(p => makeCommit(p, [])),
    ];
    const graph = buildFullGraph(commits);
    for (const path of graph.paths) {
      expect(path.color).toBeGreaterThanOrEqual(0);
      expect(path.color).toBeLessThan(DEFAULT_GRAPH_COLORS.length);
    }
    const colors = graph.paths.map(p => p.color);
    expect(new Set(colors).size).toBeLessThan(colors.length);
  });

  it('cycles overflow colors instead of collapsing them all to color 0', () => {
    // Regression for #59: with more simultaneously-active lanes than palette
    // colors, pickColor used to return 0 for every overflow lane, so all lanes
    // past the 12th rendered the same (blue) color. An octopus merge with 14
    // parents creates 14 lanes over a 12-color palette; each color should be
    // reused at most twice instead of color 0 absorbing every overflow lane.
    const parents = Array.from({ length: 14 }, (_, i) => `p${i + 1}`);
    const commits = [
      makeCommit('M', parents),
      ...parents.map(p => makeCommit(p, [])),
    ];
    const graph = buildFullGraph(commits);
    const counts = new Map<number, number>();
    for (const path of graph.paths) {
      counts.set(path.color, (counts.get(path.color) ?? 0) + 1);
    }
    const maxReuse = Math.max(...counts.values());
    expect(maxReuse).toBeLessThanOrEqual(2);
  });
});

describe('buildFullGraph lane geometry', () => {
  it('builds bending paths when lanes are created and collapse', () => {
    // A feature branch forks off main, runs in parallel, then merges back.
    // This forces lanes to shift columns (pass/goto on a non-origin column),
    // so paths must contain bends rather than a single straight segment.
    //
    //   m4 (main)   [m3]
    //   m3 (merge)  [m2, f2]   ← feature merges back into main
    //   f2          [f1]
    //   m2          [m1]
    //   f1          [m1]       ← feature forked from m1
    //   m1          [m0]
    //   m0 (root)   []
    const commits = [
      makeCommit('m4', ['m3']),
      makeCommit('m3', ['m2', 'f2']),
      makeCommit('f2', ['f1']),
      makeCommit('m2', ['m1']),
      makeCommit('f1', ['m1']),
      makeCommit('m1', ['m0']),
      makeCommit('m0', []),
    ];
    const graph = buildFullGraph(commits);

    expect(graph.dots).toHaveLength(7);
    // The merge commit (m3) is a multi-parent node.
    expect(graph.dots[1].type).toBe('merge');
    // At least one path bends: it has points spanning more than one X column.
    const hasBend = graph.paths.some(p => {
      const xs = new Set(pointsOf(p).map(pt => pt.x));
      return xs.size > 1;
    });
    expect(hasBend).toBe(true);
    // Every dot lands on a valid (finite, non-negative) coordinate.
    for (const dot of graph.dots) {
      expect(Number.isFinite(dot.center.x)).toBe(true);
      expect(dot.center.x).toBeGreaterThanOrEqual(0);
    }
  });

  it('keeps multiple concurrent lanes distinct without overlap at the fork row', () => {
    // Two independent branches off a shared root produce two separate rails
    // that must occupy different columns.
    const commits = [
      makeCommit('a2', ['a1'], [{ type: 'branch', name: 'a' }]),
      makeCommit('b2', ['b1'], [{ type: 'branch', name: 'b' }]),
      makeCommit('a1', ['root']),
      makeCommit('b1', ['root']),
      makeCommit('root', []),
    ];
    const graph = buildFullGraph(commits);
    // a2 and b2 are tips of distinct branches → different columns.
    expect(graph.dots[0].center.x).not.toBe(graph.dots[1].center.x);
  });
});

describe('buildFullGraph branch color override', () => {
  it('stamps colorOverride on the matching tip rail path and dot', () => {
    const commits = [
      makeCommit('c3', ['c2'], [{ type: 'branch', name: 'main' }]),
      makeCommit('c2', ['c1']),
      makeCommit('c1', []),
    ];
    const resolve = (name: string) => (name === 'main' ? '#abcdef' : undefined);
    const full = buildFullGraph(commits, resolve);

    // The tip's dot (index 0) belongs to the main rail.
    expect(full.dots[0].colorOverride).toBe('#abcdef');
    // The rail path carrying the tip is overridden.
    expect(full.paths.some(p => p.colorOverride === '#abcdef')).toBe(true);
  });

  it('matches remote-branch refs by name without remote prefix', () => {
    const commits = [
      makeCommit('c1', [], [{ type: 'remote-branch', name: 'main', remote: 'origin' }]),
    ];
    const resolve = (name: string) => (name === 'main' ? '#123456' : undefined);
    const full = buildFullGraph(commits, resolve);
    expect(full.dots[0].colorOverride).toBe('#123456');
  });

  it('leaves colorOverride undefined when nothing matches', () => {
    const commits = [makeCommit('c1', [], [{ type: 'branch', name: 'dev' }])];
    const resolve = () => undefined;
    const full = buildFullGraph(commits, resolve);
    expect(full.dots[0].colorOverride).toBeUndefined();
    expect(full.paths.every(p => p.colorOverride === undefined)).toBe(true);
  });

  it('is a no-op when no resolver is provided', () => {
    const commits = [makeCommit('c1', [], [{ type: 'branch', name: 'main' }])];
    const full = buildFullGraph(commits);
    expect(full.dots[0].colorOverride).toBeUndefined();
  });

  it('colors a merge link into a rail whose matching tip is lower down', () => {
    const full = buildFullGraph([
      makeCommit('a', ['p'], [{ type: 'branch', name: 'feat' }]),
      makeCommit('m', ['q', 'p'], [{ type: 'branch', name: 'dev' }]),
      makeCommit('p', ['r'], [{ type: 'branch', name: 'main' }]),
      makeCommit('q', ['r']),
      makeCommit('r', []),
    ], name => (name === 'main' ? '#ff0000' : undefined));
    expect(full.links.map(l => l.colorOverride)).toEqual(['#ff0000']);
  });

  it('colors dots above the matching tip on the same rail', () => {
    // The matching ref (origin/main) sits at the BOTTOM of the rail. The newer
    // commits above it on the same rail must still get the override — the rail
    // line is recolored when the bottom tip is processed, so the dots above
    // (snapshotted earlier in the top-down pass) must not keep the auto color.
    const commits = [
      makeCommit('c0', ['c1']),
      makeCommit('c1', ['c2']),
      makeCommit('c2', [], [{ type: 'remote-branch', name: 'main', remote: 'origin' }]),
    ];
    const resolve = (name: string) => (name === 'main' ? '#00FF00' : undefined);
    const full = buildFullGraph(commits, resolve);
    expect(full.dots.map(d => d.colorOverride)).toEqual(['#00FF00', '#00FF00', '#00FF00']);
    // The rail path is also green (it already was, pre-fix).
    expect(full.paths.some(p => p.colorOverride === '#00FF00')).toBe(true);
  });
});

describe('buildFullGraph lane sliding (#84)', () => {
  // s1..s5 open five lanes that all end at x; the long rail (l) sits to their
  // right and keeps running down to p, so it must slide left once they end.
  const commits = [
    makeCommit('s1', ['x']),
    makeCommit('s2', ['x']),
    makeCommit('s3', ['x']),
    makeCommit('s4', ['x']),
    makeCommit('s5', ['x']),
    makeCommit('l', ['p']),
    makeCommit('x', ['c1']),
    makeCommit('c1', ['c2']),
    makeCommit('c2', ['p']),
    makeCommit('p', []),
  ];

  it('slides a passing rail left at most two lanes per row', () => {
    const full = buildFullGraph(commits);
    const rail = pointsOf(full.paths[5]);
    // The final segment is the rail ending into p, not a slide: skip it.
    for (let i = 1; i < rail.length - 1; i++) {
      const dx = rail[i - 1].x - rail[i].x;
      const dy = rail[i].y - rail[i - 1].y;
      expect(dx).toBeLessThanOrEqual(24 * dy);
    }
    expect(rail[0].x).toBe(70);
    expect(rail[rail.length - 2].x).toBe(22);
  });

  it('draws a multi-row slide as a single segment', () => {
    const full = buildFullGraph(commits);
    const rail = pointsOf(full.paths[5]);
    // Slides 70 → 46 → 22 over rows 6-7, kept as one segment (no midpoint at 46).
    expect(rail.some(p => p.x === 46)).toBe(false);
    const start = rail.findIndex(p => p.x === 70 && p.y === 6);
    expect(rail[start + 1]).toEqual({ x: 22, y: 8 });
  });

  it('keeps up with a branch that ends every other row', () => {
    // n branches from the same commit, merged one after another, beside a long rail on the right.
    const n = 30;
    const commits = [
      ...Array.from({ length: n }, (_, i) => makeCommit(`b${i}`, [`e${i}`])),
      makeCommit('long', ['root']),
      ...Array.from({ length: n }, (_, i) => [makeCommit(`e${i}`, []), makeCommit(`f${i}`, [])]).flat(),
      makeCommit('root', []),
    ];
    const rail = pointsOf(buildFullGraph(commits).paths[n]);
    const longest = Math.max(...rail.slice(1).map((p, i) => (p.x === rail[i].x ? 0 : p.y - rail[i].y)));
    expect(longest).toBeLessThanOrEqual(2);
  });
});

describe('buildFullGraph rails that go straight down', () => {
  it('bends a rail in the row it moves in, however long it went straight before', () => {
    // b's rail stands beside a's for rows, then slides over once a's has ended.
    const commits = [
      makeCommit('a1', ['a2']),
      makeCommit('b1', ['b2']),
      makeCommit('a2', ['a3']),
      makeCommit('a3', ['a4']),
      makeCommit('a4', []),
      makeCommit('c1', []),
      makeCommit('b2', []),
    ];

    const rail = buildFullGraph(commits).paths[1];

    expect(pointsOf(rail)).toEqual([
      { x: 22, y: 1.5 },
      { x: 22, y: 5 },
      { x: 10, y: 6 },
      { x: 10, y: 6.5 },
    ]);
  });

  it('ends a rail at the first row of a commit listed twice', () => {
    const commits = [
      makeCommit('top', ['twice']),
      makeCommit('twice', ['base']),
      makeCommit('twice', ['base']),
      makeCommit('base', []),
    ];

    const { dots } = buildFullGraph(commits);

    expect(dots.map(d => d.center.x)).toEqual([10, 10, 22, 10]);
  });
});

describe('buildFullGraph fold flags', () => {
  it('sets dot.fold from foldState', () => {
    const commits = [makeCommit('M', ['m1']), makeCommit('m1')];
    const full = buildFullGraph(commits, undefined, { foldState: new Map([['M', 'collapsed' as const]]) });
    expect(full.dots[0].fold).toBe('collapsed');
    expect(full.dots[1].fold).toBeUndefined();
  });

  it('output is unchanged when options are omitted', () => {
    const commits = [makeCommit('M', ['m1', 'f1']), makeCommit('f1', ['m1']), makeCommit('m1')];
    expect(buildFullGraph(commits, undefined, {})).toEqual(buildFullGraph(commits));
  });

});

describe('buildFullGraph reflog-only commits (#64)', () => {
  const ghost = (hash: string, parents: string[]): Commit => ({ ...makeCommit(hash, parents), unreachable: true });

  it('flags reflog-only dots and leaves the rest alone', () => {
    const commits = [ghost('x2', ['x1']), ghost('x1', ['b']), makeCommit('a', ['b']), makeCommit('b', [])];
    const full = buildFullGraph(commits);
    expect(full.dots.map(d => d.unreachable === true)).toEqual([true, true, false, false]);
  });

  it('splits a rail at its first reachable commit', () => {
    // x is newest, so its rail owns lane 0 and carries on into b once it gets
    // there; a's rail joins it. Only the x → b stretch is reflog-only.
    const commits = [ghost('x', ['b']), makeCommit('a', ['b']), makeCommit('b', ['c']), makeCommit('c', [])];
    const full = buildFullGraph(commits);
    const gray = full.paths.filter(p => p.unreachable);
    expect(gray).toHaveLength(1);
    const ys = pointsOf(gray[0]).map(p => p.y);
    expect(Math.min(...ys)).toBe(0.5);
    expect(Math.max(...ys)).toBe(2.5);
    // The rail continues from b's row as a normal path, same color.
    const cont = full.paths.find(p => !p.unreachable && pointsOf(p)[0].y === 2.5);
    expect(cont).toBeDefined();
    expect(cont!.color).toBe(gray[0].color);
    expect(pointsOf(cont!)[0]).toEqual(pointsOf(gray[0]).at(-1));
  });

  it('keeps a reflog-only rail that ends into another rail gray to the end', () => {
    const commits = [makeCommit('a', ['b']), ghost('x', ['b']), makeCommit('b', [])];
    const full = buildFullGraph(commits);
    expect(full.paths.filter(p => p.unreachable)).toHaveLength(1);
    expect(full.paths.filter(p => !p.unreachable)).toHaveLength(1);
  });

  it('flags merge links and merge-parent rails of reflog-only merges', () => {
    const commits = [
      makeCommit('m', ['b', 'f']),
      ghost('xm', ['b', 'f']),
      makeCommit('b', ['r']),
      makeCommit('f', ['r']),
      makeCommit('r', []),
    ];
    const full = buildFullGraph(commits);
    // xm's second parent f already has m's rail, so it links in: gray.
    expect(full.links).toHaveLength(1);
    expect(full.links[0].unreachable).toBe(true);
  });

  it('marks nothing when there are no reflog-only commits', () => {
    const commits = [makeCommit('a', ['b']), makeCommit('b', [])];
    expect(JSON.stringify(buildFullGraph(commits))).not.toContain('unreachable');
  });
});

describe('buildFullGraph lanes beside a slide', () => {
  // a1..a6 open six lanes that all end at b, so the long rail (L) to their
  // right slides left over several rows. While it slides, merge c opens a new
  // lane (v) to its right that carries commits v1..v3.
  const commits = [
    makeCommit('a1', ['b']),
    makeCommit('a2', ['b']),
    makeCommit('a3', ['b']),
    makeCommit('a4', ['b']),
    makeCommit('a5', ['b']),
    makeCommit('a6', ['b']),
    makeCommit('L', ['z']),
    makeCommit('b', ['c']),
    makeCommit('c', ['d', 'v1']),
    makeCommit('v1', ['v2']),
    makeCommit('v2', ['v3']),
    makeCommit('v3', ['d']),
    makeCommit('d', ['z']),
    makeCommit('z', []),
  ];

  it('never bends a line right and straight back left (no hook)', () => {
    const full = buildFullGraph(commits);
    for (const path of full.paths) {
      const p = pointsOf(path);
      for (let i = 1; i < p.length; i++) {
        // A repeated point would hide a reversal from the check below.
        expect(p[i], JSON.stringify(p)).not.toEqual(p[i - 1]);
      }
      for (let i = 1; i < p.length - 1; i++) {
        const hook = p[i - 1].x < p[i].x && p[i + 1].x < p[i].x;
        expect(hook, JSON.stringify(p)).toBe(false);
      }
    }
  });

  it('keeps consecutive commits on one lane in a straight column while lanes to the left slide', () => {
    const full = buildFullGraph(commits);
    const x = (hash: string) => full.dots[commits.findIndex(c => c.hash === hash)].center.x;
    expect(x('v2')).toBe(x('v1'));
  });

  it('moves a commit lane left once the lanes to its left have settled', () => {
    // Linear history on lane 1 after lane 0 ends must not stay stranded on the right.
    const linear = [
      makeCommit('t', ['m2']),
      makeCommit('m1', ['m2']),
      makeCommit('m2', ['m3']),
      makeCommit('m3', ['m4']),
      makeCommit('m4', []),
    ];
    const full = buildFullGraph(linear);
    expect(full.dots[3].center.x).toBe(full.dots[0].center.x);
  });
});
