import { describe, it, expect } from 'vitest';
import { resolveDrop, dragMessage, exceedsDragThreshold, DRAG_THRESHOLD_PX, autoScrollStep } from '../dragDrop';

const locals = new Set(['main', 'feature', 'develop']);

describe('resolveDrop', () => {
  it('ignores an empty source or target', () => {
    expect(resolveDrop('', 'main', locals)).toEqual({ kind: 'ignore' });
    expect(resolveDrop('feature', '', locals)).toEqual({ kind: 'ignore' });
  });

  it('ignores when source or target is not a local branch', () => {
    expect(resolveDrop('feature', 'origin/main', locals)).toEqual({ kind: 'ignore' });
    expect(resolveDrop('v1.0', 'main', locals)).toEqual({ kind: 'ignore' });
  });

  it('ignores dropping a branch onto itself', () => {
    expect(resolveDrop('feature', 'feature', locals)).toEqual({ kind: 'ignore' });
  });

  it('returns a menu resolution for a valid local->local drop', () => {
    expect(resolveDrop('feature', 'main', locals)).toEqual({ kind: 'menu', source: 'feature', target: 'main' });
  });
});

describe('drag message builders', () => {
  it('builds a dragRebase message without dirty options by default', () => {
    expect(dragMessage({ op: 'rebase', source: 'feature', target: 'main' })).toEqual({ type: 'dragRebase', payload: { source: 'feature', target: 'main' } });
  });

  it('builds a dragMerge message without dirty options by default', () => {
    expect(dragMessage({ op: 'merge', source: 'feature', target: 'main', mode: 'no-ff' })).toEqual({ type: 'dragMerge', payload: { source: 'feature', target: 'main', mode: 'no-ff' } });
  });

  it('spreads a dirty payload into the dragRebase message', () => {
    expect(dragMessage({ op: 'rebase', source: 'feature', target: 'main' }, { localChanges: 'stash' })).toEqual({
      type: 'dragRebase', payload: { source: 'feature', target: 'main', localChanges: 'stash' },
    });
  });
});

describe('exceedsDragThreshold', () => {
  it('stays below the threshold for small jitter', () => {
    expect(exceedsDragThreshold(10, 10, 10, 10)).toBe(false);
    expect(exceedsDragThreshold(10, 10, 12, 11)).toBe(false);
  });

  it('starts a drag once the pointer travels the threshold in any direction', () => {
    expect(exceedsDragThreshold(10, 10, 10 + DRAG_THRESHOLD_PX, 10)).toBe(true);
    expect(exceedsDragThreshold(10, 10, 10, 10 - DRAG_THRESHOLD_PX)).toBe(true);
    expect(exceedsDragThreshold(10, 10, 14, 14)).toBe(true);
  });
});

describe('autoScrollStep', () => {
  // Container from y=100 to y=500, 40px bands, max 20px/frame.
  const step = (y: number) => autoScrollStep(y, 100, 500, 40, 20);

  it('does not scroll in the middle of the container', () => {
    expect(step(300)).toBe(0);
    expect(step(140)).toBe(0);
    expect(step(460)).toBe(0);
  });

  it('scrolls up near the top and down near the bottom, faster toward the edge', () => {
    expect(step(130)).toBeLessThan(0);
    expect(step(101)).toBeLessThan(step(130));
    expect(step(470)).toBeGreaterThan(0);
    expect(step(499)).toBeGreaterThan(step(470));
  });

  it('caps at the max step once the pointer leaves the container', () => {
    expect(step(100)).toBe(-20);
    expect(step(0)).toBe(-20);
    expect(step(500)).toBe(20);
    expect(step(900)).toBe(20);
  });

  it('shrinks the bands on a short viewport so they do not overlap', () => {
    expect(autoScrollStep(130, 100, 160, 40, 20)).toBe(0);
    expect(autoScrollStep(105, 100, 160, 40, 20)).toBeLessThan(0);
  });

  it('never scrolls a zero-height container', () => {
    expect(autoScrollStep(100, 100, 100)).toBe(0);
  });
});
