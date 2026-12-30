import { describe, it, expect } from 'vitest';
import { applyGraphFilters, expandableMerges, SIMPLIFIED } from '../commit-filter';
import type { Commit, Ref } from '../types';
import { commit as c } from './commit-fixture';
import { UNCOMMITTED_HASH } from '../uncommitted';

const branch = (name: string): Ref => ({ type: 'branch', name });
const tag = (name: string): Ref => ({ type: 'tag', name });

const hashes = (cs: Commit[]) => cs.map(x => x.hash);
const parentsOf = (cs: Commit[], h: string) => cs.find(x => x.hash === h)!.parents;
const none = new Set<string>();

// main: M merges feature (f2 <- f1) that forked at m1.
const merged = () => [c('M', ['m1', 'f2']), c('f2', ['f1']), c('f1', ['m1']), c('m1')];

// Outer merge O brings in a feature branch that itself contains merge I (of g1).
const nested = () => [
  c('O', ['m1', 'f3']),
  c('f3', ['I']),
  c('I', ['f2', 'g1']),
  c('g1', ['f1']),
  c('f2', ['f1']),
  c('f1', ['m1']),
  c('m1'),
];

describe('applyGraphFilters', () => {
  it('returns the input array untouched when nothing is on', () => {
    const raw = merged();
    const r = applyGraphFilters(raw, { collapsed: none, simplify: false });
    expect(r.commits).toBe(raw);
    expect(r.hiddenBy.size).toBe(0);
    expect(r.foldState.get('M')).toBe('expanded');
  });

  it('returns the input array when a fold hides nothing', () => {
    // The merged commit is a stash row, which always stays.
    const raw = [c('M', ['m1', 's']), c('s', [], [{ type: 'stash', name: 'stash@{0}' } as Ref]), c('m1')];
    const r = applyGraphFilters(raw, { collapsed: new Set(['M']), simplify: false });
    expect(r.commits).toBe(raw);
    expect(r.hiddenBy.size).toBe(0);
  });

  it('counts a commit that is listed twice as one', () => {
    const raw = [...merged(), c('f1', ['m1'])];
    const r = applyGraphFilters(raw, { collapsed: new Set(['M']), simplify: false });
    expect(hashes(r.commits)).toEqual(['M', 'm1']);
    expect(r.collapsedCount.get('M')).toBe(2);
  });

  it('collapses a merged feature branch', () => {
    const r = applyGraphFilters(merged(), { collapsed: new Set(['M']), simplify: false });
    expect(hashes(r.commits)).toEqual(['M', 'm1']);
    expect(parentsOf(r.commits, 'M')).toEqual(['m1']);
    expect(r.collapsedCount.get('M')).toBe(2);
    expect(r.hiddenBy.get('f1')).toBe('M');
    expect(r.hiddenBy.get('f2')).toBe('M');
    expect(r.foldState.get('M')).toBe('collapsed');
  });

  it('keeps commits a visible non-folded child still needs', () => {
    // The feature branch kept going after M: its tip t is still shown.
    const raw = [c('t', ['f2'], [branch('feature')]), ...merged()];
    const r = applyGraphFilters(raw, { collapsed: new Set(['M']), simplify: false });
    expect(hashes(r.commits)).toEqual(['t', 'M', 'f2', 'f1', 'm1']);
    expect(parentsOf(r.commits, 'M')).toEqual(['m1', 'f2']);
    expect(r.foldState.has('M')).toBe(false);
  });

  it('nested merges are hidden by the outer fold and attributed to it', () => {
    const both = applyGraphFilters(nested(), { collapsed: new Set(['O', 'I']), simplify: false });
    expect(hashes(both.commits)).toEqual(['O', 'm1']);
    expect(both.collapsedCount.get('O')).toBe(5);
    expect(both.hiddenBy.get('g1')).toBe('O');
    expect(both.hiddenBy.get('I')).toBe('O');

    // Expanding the outer merge leaves the inner one folded.
    const inner = applyGraphFilters(nested(), { collapsed: new Set(['I']), simplify: false });
    expect(hashes(inner.commits)).toEqual(['O', 'f3', 'I', 'f2', 'f1', 'm1']);
    expect(inner.hiddenBy.get('g1')).toBe('I');
    expect(inner.foldState.get('O')).toBe('expanded');
    expect(inner.foldState.get('I')).toBe('collapsed');
  });

  it('octopus merge hides every non-first parent branch', () => {
    const raw = [c('M', ['m1', 'a1', 'b1']), c('a1', ['m1']), c('b1', ['m1']), c('m1')];
    const r = applyGraphFilters(raw, { collapsed: new Set(['M']), simplify: false });
    expect(hashes(r.commits)).toEqual(['M', 'm1']);
    expect(parentsOf(r.commits, 'M')).toEqual(['m1']);
    expect(r.collapsedCount.get('M')).toBe(2);
  });

  it('merge whose second parent is outside the window is not expandable', () => {
    const raw = [c('M', ['m1', 'zz']), c('m1')];
    const r = applyGraphFilters(raw, { collapsed: new Set(['M']), simplify: false });
    expect(r.foldState.has('M')).toBe(false);
    expect(hashes(r.commits)).toEqual(['M', 'm1']);
    expect(parentsOf(r.commits, 'M')).toEqual(['m1', 'zz']);
  });

  it('counts the commits hidden under a fold, a tagged one included', () => {
    const raw = [c('M', ['m1', 'f2']), c('f2', ['f1']), c('f1', ['m1'], [tag('v1')]), c('m1')];
    const r = applyGraphFilters(raw, { collapsed: new Set(['M']), simplify: false });
    expect(r.collapsedCount.get('M')).toBe(2);
    expect(hashes(r.commits)).toEqual(['M', 'm1']);
  });

  it('stash rows and UNCOMMITTED are never hidden or expandable', () => {
    const raw = [
      c(UNCOMMITTED_HASH, ['S']),
      c('S', ['m2', 'idx'], [{ type: 'stash', name: 'stash@{0}' }]),
      c('idx', ['m2']),
      c('m2', ['m1']),
      c('m1', ['m0']),
      c('m0'),
    ];
    expect(expandableMerges(raw).has('S')).toBe(false);
    const r = applyGraphFilters(raw, { collapsed: new Set(['S']), simplify: true });
    expect(hashes(r.commits)).toContain(UNCOMMITTED_HASH);
    expect(hashes(r.commits)).toContain('S');
    expect(r.foldState.has('S')).toBe(false);
  });

  it('simplify rewires a linear chain to the nearest kept ancestor', () => {
    const raw = [c('a', ['b'], [branch('main')]), c('b', ['c']), c('c', ['d']), c('d')];
    const r = applyGraphFilters(raw, { collapsed: none, simplify: true });
    expect(hashes(r.commits)).toEqual(['a', 'd']);
    expect(parentsOf(r.commits, 'a')).toEqual(['d']);
    expect(r.simplifiedCount.get('a')).toBe(2);
    expect(r.simplifiedCount.has('d')).toBe(false);
    expect(r.hiddenBy.get('b')).toBe(SIMPLIFIED);
  });

  it('simplify keeps tips, merges, forks, first and last row', () => {
    const raw = [
      c('t', ['x1'], [branch('t')]),
      c('x1', ['F']),
      c('u', ['y1'], [branch('u')]),
      c('y1', ['F']),
      c('F', ['z']),
      c('z', ['r']),
      c('r'),
    ];
    const r = applyGraphFilters(raw, { collapsed: none, simplify: true });
    expect(hashes(r.commits)).toEqual(['t', 'u', 'F', 'r']);
    expect(parentsOf(r.commits, 't')).toEqual(['F']);
    expect(parentsOf(r.commits, 'u')).toEqual(['F']);
    expect(parentsOf(r.commits, 'F')).toEqual(['r']);
    // Each hidden run is counted once, on the kept commit above it.
    expect(Object.fromEntries(r.simplifiedCount)).toEqual({ t: 1, u: 1, F: 1 });

    const withMerge = applyGraphFilters(
      [c('top', ['M'], [branch('main')]), ...merged()],
      { collapsed: none, simplify: true },
    );
    expect(hashes(withMerge.commits)).toContain('M');
  });

  it('simplify keeps an expanded merge\'s branch visible', () => {
    // Hiding the whole branch would resolve it back to the fork point, the
    // merge's own first parent, and the expanded merge would draw as a line.
    const raw = [
      c('top', ['M'], [branch('main')]),
      c('M', ['m1', 'f2']),
      c('f2', ['f1']),
      c('f1', ['m1']),
      c('m1', ['m0']),
      c('m0'),
    ];
    const r = applyGraphFilters(raw, { collapsed: none, simplify: true });
    expect(r.foldState.get('M')).toBe('expanded');
    expect(hashes(r.commits)).toEqual(['top', 'M', 'f2', 'm1', 'm0']);
    expect(parentsOf(r.commits, 'M')).toEqual(['m1', 'f2']);
    expect(parentsOf(r.commits, 'f2')).toEqual(['m1']);
    expect(r.simplifiedCount.get('f2')).toBe(1);
  });

  it('simplify keeps childless tips even without a ref', () => {
    // An unreachable pre-rebase copy (reflog commits on) has no ref at its tip.
    const raw = [
      c('T', ['n2'], [branch('main')]),
      c('n2', ['n1']),
      c('o2', ['o1']),
      c('n1', ['base']),
      c('o1', ['base']),
      c('base', ['r']),
      c('r'),
    ];
    const r = applyGraphFilters(raw, { collapsed: none, simplify: true });
    expect(hashes(r.commits)).toEqual(['T', 'o2', 'base', 'r']);
    expect(Object.fromEntries(r.simplifiedCount)).toEqual({ T: 2, o2: 1 });
  });

  it('nested octopus collapse never hides a parent a visible commit still uses', () => {
    const raw = [
      c('Y', ['Z'], [branch('y')]),
      c('M', ['m0', 'M2']),
      c('M2', ['a', 'X', 'Z']),
      c('a', ['m0']),
      c('X', ['m0']),
      c('Z', ['m0']),
      c('m0'),
    ];
    const r = applyGraphFilters(raw, { collapsed: new Set(['M', 'M2']), simplify: false });
    const visible = new Set(hashes(r.commits));
    expect(visible.has('Z')).toBe(true);
    for (const commit of r.commits) {
      for (const p of commit.parents) {
        if (raw.some(x => x.hash === p)) expect(visible.has(p)).toBe(true);
      }
    }
  });

  it('collapse then simplify keeps the collapsed merge', () => {
    const raw = [
      c('top', ['M'], [branch('main')]),
      c('M', ['m1', 'f2']),
      c('f2', ['f1']),
      c('f1', ['m1']),
      c('m1', ['m0']),
      c('m0'),
    ];
    const r = applyGraphFilters(raw, { collapsed: new Set(['M']), simplify: true });
    expect(hashes(r.commits)).toEqual(['top', 'M', 'm0']);
    expect(parentsOf(r.commits, 'M')).toEqual(['m0']);
    expect(r.simplifiedCount.get('M')).toBe(1);
    expect(r.foldState.get('M')).toBe('collapsed');
    expect(r.hiddenBy.get('f1')).toBe('M');
    expect(r.hiddenBy.get('m1')).toBe(SIMPLIFIED);
  });

  it('is independent of row order', () => {
    const topo = nested();
    const shuffled = [topo[4], topo[0], topo[6], topo[2], topo[5], topo[1], topo[3]];
    const opts = { collapsed: new Set(['I']), simplify: false };
    const a = applyGraphFilters(topo, opts);
    const b = applyGraphFilters(shuffled, opts);
    expect(new Set(hashes(b.commits))).toEqual(new Set(hashes(a.commits)));
    expect(new Map(b.hiddenBy)).toEqual(new Map(a.hiddenBy));
    expect(expandableMerges(shuffled)).toEqual(expandableMerges(topo));
  });

  // A wall-clock bound flakes on a slow or instrumented (--coverage) runner;
  // a quadratic pass over 50k commits would instead blow the 5s timeout.
  it('handles a 50k linear chain', () => {
    const n = 50_000;
    const raw: Commit[] = [];
    for (let i = 0; i < n; i++) raw.push(c(`c${i}`, i + 1 < n ? [`c${i + 1}`] : [], i === 0 ? [branch('main')] : []));
    const r = applyGraphFilters(raw, { collapsed: none, simplify: true });
    expect(hashes(r.commits)).toEqual(['c0', `c${n - 1}`]);
  }, 5_000);

  it('expandableMerges matches foldState keys when nothing is collapsed', () => {
    const raw = nested();
    const r = applyGraphFilters(raw, { collapsed: none, simplify: false });
    expect(new Set(r.foldState.keys())).toEqual(expandableMerges(raw));
    expect(expandableMerges(raw)).toEqual(new Set(['O', 'I']));
  });
});
