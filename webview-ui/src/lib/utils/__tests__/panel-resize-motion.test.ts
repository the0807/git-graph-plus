import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { uiStore } from '../../stores/ui.svelte';
import { slideWidth } from '../panel-resize-motion.svelte';

const column = document.createElement('div');
const child = column.appendChild(document.createElement('p'));
let animated: [Element, Keyframe[]][];

beforeEach(() => {
  animated = [];
  let width = 260;
  Object.defineProperty(column, 'offsetWidth', { configurable: true, get: () => width });
  Object.defineProperty(column, 'clientWidth', { configurable: true, get: () => width });
  vi.spyOn(Element.prototype, 'animate').mockImplementation(function (this: Element, frames) {
    animated.push([this, frames as Keyframe[]]);
    if (this === column) width = 60; // as in a browser, from the first frame on
    return {} as Animation;
  });
});
afterEach(() => { vi.restoreAllMocks(); uiStore.animations = true; });

describe('slideWidth', () => {
  it('opens the column with its content at the final width', () => {
    slideWidth(column, 60);
    expect(animated.map(([el, frames]) => [el, frames.map(f => f.width)])).toEqual([
      [column, ['60px', '260px']],
      [child, ['260px', '260px']],
    ]);
  });

  it('does nothing with motion off, or when the width stays', () => {
    slideWidth(column, 260);
    uiStore.animations = false;
    slideWidth(column, 60);
    expect(animated).toEqual([]);
  });
});
