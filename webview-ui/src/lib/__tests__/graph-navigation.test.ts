import { describe, it, expect } from 'vitest';
import { MAX_JUMP_PATH, computeNavigationTarget, computeScrollTop, computeJumpTarget, isRowOffscreen } from '../graph-navigation';

// Newest-first list. Linear chain a <- b <- c with a merge:
//   a (top/newest)  parents: [b]
//   b               parents: [c, d]   (merge: first parent c, second d)
//   c               parents: [e]
//   d               parents: [e]
//   e (bottom)      parents: []
const commits = [
  { hash: 'a', parents: ['b'] },
  { hash: 'b', parents: ['c', 'd'] },
  { hash: 'c', parents: ['e'] },
  { hash: 'd', parents: ['e'] },
  { hash: 'e', parents: [] },
];

describe('computeNavigationTarget', () => {
  it('steps one row, stopping at either end', () => {
    expect(computeNavigationTarget(commits, 'a', 'down', false)).toBe('b');
    expect(computeNavigationTarget(commits, 'b', 'up', false)).toBe('a');
    expect(computeNavigationTarget(commits, 'e', 'down', false)).toBeNull();
    expect(computeNavigationTarget(commits, 'a', 'up', false)).toBeNull();
  });

  it('selects the top row when nothing shown is selected', () => {
    expect(computeNavigationTarget(commits, null, 'down', false)).toBe('a');
    expect(computeNavigationTarget(commits, null, 'up', false)).toBe('a');
    expect(computeNavigationTarget(commits, 'zzz', 'down', false)).toBe('a');
    expect(computeNavigationTarget([], 'a', 'down', false)).toBeNull();
  });

  it('jumps down to the first parent, of a merge too, and nowhere without one', () => {
    expect(computeNavigationTarget(commits, 'a', 'down', true)).toBe('b');
    expect(computeNavigationTarget(commits, 'b', 'down', true)).toBe('c');
    expect(computeNavigationTarget(commits, 'e', 'down', true)).toBeNull();
  });

  it('jumps up to the newest child, and nowhere without one', () => {
    expect(computeNavigationTarget(commits, 'b', 'up', true)).toBe('a');
    // both c and d have parent e; c (index 2) is newer than d (index 3)
    expect(computeNavigationTarget(commits, 'e', 'up', true)).toBe('c');
    expect(computeNavigationTarget(commits, 'a', 'up', true)).toBeNull();
  });
});

// rowHeight 30, viewportHeight 300 → 10 rows fit. scrollTop 0 shows rows 0..9
// (row 9 occupies y 270..300, exactly the bottom edge).
describe('computeScrollTop', () => {
  describe("align 'edge' (keyboard step navigation)", () => {
    it('returns null for a fully visible row, the one at the bottom edge included', () => {
      expect(computeScrollTop(5, 30, 0, 300, 'edge')).toBeNull();
      expect(computeScrollTop(9, 30, 0, 300, 'edge')).toBeNull();
    });

    it('moves as little as it takes to show a row outside the viewport', () => {
      // row 10 is just below the fold; bring it to the bottom edge.
      expect(computeScrollTop(10, 30, 0, 300, 'edge')).toBe(30);
      // viewport showing rows 1..10 (scrollTop 30); row 0 comes to the top edge.
      expect(computeScrollTop(0, 30, 30, 300, 'edge')).toBe(0);
      expect(computeScrollTop(1, 30, 60, 300, 'edge')).toBe(30);
    });
  });

  describe("align 'edge' with a 3-row scroll margin", () => {
    it('leaves the row alone while it stays outside the margin band', () => {
      // rows 0..9 visible; row 6 bottom (210) is exactly the lower margin line.
      expect(computeScrollTop(6, 30, 0, 300, 'edge', 3)).toBeNull();
    });

    it('scrolls down early to keep 3 rows below the selection', () => {
      // row 7 enters the bottom margin band; scroll one row so rows 8,9,10 stay visible.
      expect(computeScrollTop(7, 30, 0, 300, 'edge', 3)).toBe(30);
    });

    it('scrolls up early to keep 3 rows above the selection', () => {
      // viewport at rows 5..14 (scrollTop 150); selecting row 5 keeps rows 2,3,4 above.
      expect(computeScrollTop(5, 30, 150, 300, 'edge', 3)).toBe(60);
    });

    it('returns a value the browser clamps to 0 near the top of the list', () => {
      // row 0 wants 3 rows above it that do not exist; -90 clamps to 0 on assignment.
      expect(computeScrollTop(0, 30, 0, 300, 'edge', 3)).toBe(-90);
    });

    it('ignores the margin in center mode', () => {
      expect(computeScrollTop(20, 30, 0, 300, 'center', 3)).toBe(465);
    });
  });

  describe("align 'center' (search navigation)", () => {
    it('centers a row outside the viewport, and leaves a visible one', () => {
      // targetY 600 - 150 + 15 = 465
      expect(computeScrollTop(20, 30, 0, 300, 'center')).toBe(465);
      // targetY 0 - 150 + 15 = -135 (browser clamps to 0 on assignment)
      expect(computeScrollTop(0, 30, 300, 300, 'center')).toBe(-135);
      expect(computeScrollTop(5, 30, 0, 300, 'center')).toBeNull();
    });
  });
});

// Graph for jump-path tests (newest-first):
//   a  parents [b]
//   b  parents [c, d]   (merge: first parent c, second d)
//   c  parents [e]
//   d  parents [e]
//   e  parents []
// e has two children: c (index 2, newest) and d (index 3).
const jg = [
  { hash: 'a', parents: ['b'] },
  { hash: 'b', parents: ['c', 'd'] },
  { hash: 'c', parents: ['e'] },
  { hash: 'd', parents: ['e'] },
  { hash: 'e', parents: [] },
];

describe('computeJumpTarget', () => {
  it('returns the top row with a fresh path when nothing is selected', () => {
    expect(computeJumpTarget(jg, null, 'down', [])).toEqual({ target: 'a', path: ['a'] });
  });

  it('returns null and an empty path for an empty commit list', () => {
    expect(computeJumpTarget([], 'a', 'down', ['a'])).toEqual({ target: null, path: [] });
  });

  it('pushes the first parent when descending from a fresh path', () => {
    // c -> parents[0] = e
    expect(computeJumpTarget(jg, 'c', 'down', [])).toEqual({ target: 'e', path: ['c', 'e'] });
  });

  it('pushes the newest child when ascending from a fresh path', () => {
    // children of e are c (newest) and d; newest is c
    expect(computeJumpTarget(jg, 'e', 'up', [])).toEqual({ target: 'c', path: ['e', 'c'] });
  });

  it('ascends back to the origin child even when it is not the newest', () => {
    // descended d -> e; ascending must return to d, not the newest child c
    expect(computeNavigationTarget(jg, 'e', 'up', true)).toBe('c'); // baseline: stateless picks c
    expect(computeJumpTarget(jg, 'e', 'up', ['d', 'e'])).toEqual({ target: 'd', path: ['d'] });
  });

  it('descends back to the parent we came from on a merge commit', () => {
    // ascended d -> b (b is a child of d); descending must return to d, not parents[0]=c
    expect(computeNavigationTarget(jg, 'b', 'down', true)).toBe('c'); // baseline: stateless picks c
    expect(computeJumpTarget(jg, 'b', 'down', ['d', 'b'])).toEqual({ target: 'd', path: ['d'] });
  });

  it('retraces a multi-level descent one step per reverse jump', () => {
    // descend a -> b -> c -> e
    expect(computeJumpTarget(jg, 'a', 'down', [])).toEqual({ target: 'b', path: ['a', 'b'] });
    expect(computeJumpTarget(jg, 'b', 'down', ['a', 'b'])).toEqual({ target: 'c', path: ['a', 'b', 'c'] });
    expect(computeJumpTarget(jg, 'c', 'down', ['a', 'b', 'c'])).toEqual({ target: 'e', path: ['a', 'b', 'c', 'e'] });
    // ascend retraces e -> c -> b -> a
    expect(computeJumpTarget(jg, 'e', 'up', ['a', 'b', 'c', 'e'])).toEqual({ target: 'c', path: ['a', 'b', 'c'] });
    expect(computeJumpTarget(jg, 'c', 'up', ['a', 'b', 'c'])).toEqual({ target: 'b', path: ['a', 'b'] });
    expect(computeJumpTarget(jg, 'b', 'up', ['a', 'b'])).toEqual({ target: 'a', path: ['a'] });
  });

  it('re-anchors when the path tail does not match the current selection', () => {
    // stale path [a, b]; current is c -> treated as fresh [c], then push first parent e
    expect(computeJumpTarget(jg, 'c', 'down', ['a', 'b'])).toEqual({ target: 'e', path: ['c', 'e'] });
  });

  it('takes the default and pushes when prev is not a loaded neighbor', () => {
    // prev 'z' is not in the list -> not a retrace; ascend default newest child of c is b
    expect(computeJumpTarget(jg, 'c', 'up', ['z', 'c'])).toEqual({ target: 'b', path: ['z', 'c', 'b'] });
  });

  it('drops the oldest entry when the path exceeds maxPath', () => {
    // prev 'a' is not a parent of b -> default parents[0]=c pushed; cap 2 keeps the last two
    expect(computeJumpTarget(jg, 'b', 'down', ['a', 'b'], 2)).toEqual({ target: 'c', path: ['b', 'c'] });
  });

  it('no-ops and preserves the path when the first parent is not loaded', () => {
    // e has no parents
    expect(computeJumpTarget(jg, 'e', 'down', ['d', 'e'])).toEqual({ target: null, path: ['d', 'e'] });
  });

  it('no-ops and preserves the path when there is no loaded child', () => {
    // a has no children
    expect(computeJumpTarget(jg, 'a', 'up', ['a'])).toEqual({ target: null, path: ['a'] });
  });
});

describe('isRowOffscreen', () => {
  it('is true only for a row wholly above or below the viewport', () => {
    // row 0 spans 0..30px; viewport is 300..900
    expect(isRowOffscreen(0, 30, 300, 600)).toBe(true);
    // row 40 spans 1200..1230px; viewport is 0..600
    expect(isRowOffscreen(40, 30, 0, 600)).toBe(true);
    expect(isRowOffscreen(10, 30, 0, 600)).toBe(false);
    // row 20 spans 600..630px; viewport is 0..610 (overlaps 600..610)
    expect(isRowOffscreen(20, 30, 0, 610)).toBe(false);
    // no HEAD
    expect(isRowOffscreen(-1, 30, 0, 600)).toBe(false);
  });
});

// The graph passes a hash -> position map so a keypress doesn't scan the list.
describe('navigation with a position map', () => {
  const list = [
    { hash: 'a', parents: ['b'] },
    { hash: 'b', parents: ['c'] },
    { hash: 'c', parents: [] },
  ];
  const positions = new Map(list.map((c, i) => [c.hash, i]));
  // Any scan for a hash fails the test.
  const noScan = Object.assign([...list], {
    findIndex: () => { throw new Error('scanned'); },
    some: () => { throw new Error('scanned'); },
  });

  it('steps and jumps by the map without scanning the commits', () => {
    expect(computeNavigationTarget(noScan, 'b', 'down', false, positions)).toBe('c');
    expect(computeNavigationTarget(noScan, 'a', 'down', true, positions)).toBe('b');
    expect(computeJumpTarget(noScan, 'a', 'down', [], MAX_JUMP_PATH, positions)).toEqual({ target: 'b', path: ['a', 'b'] });
    expect(computeJumpTarget(noScan, 'b', 'up', ['a', 'b'], MAX_JUMP_PATH, positions)).toEqual({ target: 'a', path: ['a'] });
  });

  it('treats a hash missing from the map as not loaded', () => {
    expect(computeNavigationTarget(noScan, 'zzz', 'down', false, positions)).toBe('a');
  });
});
