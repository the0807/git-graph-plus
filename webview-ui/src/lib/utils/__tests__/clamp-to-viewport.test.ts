import { describe, it, expect } from 'vitest';
import { clampToViewport } from '../clamp-to-viewport';

const vp = { width: 800, height: 600 };

describe('clampToViewport', () => {
  it('keeps a box that fits where it was asked', () => {
    expect(clampToViewport(10, 20, { width: 200, height: 100 }, vp)).toEqual({ x: 10, y: 20 });
  });

  it('pulls an overflowing box back in, a margin from the edge', () => {
    expect(clampToViewport(700, 550, { width: 200, height: 100 }, vp)).toEqual({ x: 596, y: 496 });
  });

  it('never goes past the top-left corner for a box bigger than the viewport', () => {
    expect(clampToViewport(10, 10, { width: 900, height: 700 }, vp)).toEqual({ x: 0, y: 0 });
  });
});
