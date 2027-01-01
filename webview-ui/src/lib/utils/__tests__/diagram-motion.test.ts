import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { uiStore } from '../../stores/ui.svelte';
import { DiagramGlide } from '../diagram-motion.svelte';
import Cards from './CardsFixture.svelte';

const animate = vi.fn();
let state = 'running';
beforeEach(() => {
  uiStore.animations = true;
  state = 'running';
  animate.mockReset().mockImplementation(() => ({ get playState() { return state; } }));
  vi.spyOn(Element.prototype, 'animate').mockImplementation(function (this: Element, ...args: unknown[]) { return animate((this as HTMLElement).dataset.card, ...args); });
  // Each card 100px below the one before.
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return [...this.parentElement!.children].indexOf(this) * 100; });
});
afterEach(() => { vi.restoreAllMocks(); });
const moves = () => animate.mock.calls.map(([card, [from]]) => [card, from]);
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

describe('followCards', () => {
  it('slides the cards that stay and fades new ones in, until all are at rest', async () => {
    const measure = vi.fn();
    const { rerender, unmount } = render(Cards, { ids: ['a', 'b'], measure });
    await tick();
    expect([moves(), measure.mock.calls.length]).toEqual([[], 1]);
    await rerender({ ids: ['new', 'a', 'b'] });
    expect(moves()).toEqual([['new', { opacity: 0 }], ['a', { translate: '0px -100px' }], ['b', { translate: '0px -100px' }]]);
    await frame();
    await frame();
    const during = measure.mock.calls.length;
    expect(during).toBeGreaterThan(2);
    state = 'finished';
    await frame();
    const after = measure.mock.calls.length;
    await frame();
    await frame();
    expect(measure.mock.calls.length).toBe(after);
    unmount();
  });

  it('leaves cards alone that are where they were', async () => {
    const { rerender } = render(Cards, { ids: ['a', 'b'], measure: () => {} });
    await rerender({ ids: ['a', 'b'] });
    expect(moves()).toEqual([]);
  });

  it('only measures with the animations off, and stops when it goes', async () => {
    const measure = vi.fn();
    uiStore.animations = false;
    const { rerender, unmount } = render(Cards, { ids: ['a'], measure });
    await rerender({ ids: ['b', 'a'] });
    expect([moves(), measure.mock.calls.length]).toEqual([[], 2]);
    uiStore.animations = true;
    await rerender({ ids: ['a', 'b'] });
    unmount();
    const { length } = measure.mock.calls;
    await frame();
    await frame();
    expect(measure.mock.calls.length).toBe(length);
  });
});

describe('DiagramGlide', () => {
  /** A view 200px high on a card with the row at `row`, and what it does for it. */
  function show(card: [number, number], row: [number, number], { moves = true, scrolled = 0 } = {}) {
    const [canvas, content, cardEl, rowEl] = Array.from({ length: 4 }, () => document.createElement('div'));
    canvas.scrollTop = scrolled;
    const at = (el: HTMLElement, [top, bottom]: [number, number], scrolls = true) => {
      el.getBoundingClientRect = () => ({ left: 0, right: 100, width: 100, top: top - (scrolls ? canvas.scrollTop : 0), bottom: bottom - (scrolls ? canvas.scrollTop : 0), height: bottom - top }) as DOMRect;
    };
    at(canvas, [0, 200], false);
    at(content, [0, 1000]);
    at(cardEl, card);
    at(rowEl, row);
    new DiagramGlide().reveal(canvas, content, rowEl, cardEl, moves);
    return [canvas.scrollTop, animate.mock.calls.map(([, [from]]) => (from as { translate: string }).translate)];
  }

  it('scrolls no further than the card of the job needs, and moves it there', () => {
    expect(show([150, 250], [210, 230])).toEqual([60, ['0px 60px']]);
    animate.mockClear();
    expect(show([50, 150], [60, 80], { scrolled: 300 })).toEqual([40, ['0px -260px']]);
  });

  it('goes by the row where the card is higher than the view', () => {
    expect(show([0, 600], [400, 420])[0]).toBe(230);
  });

  it('stays where the job is in view, and only jumps as the view opens or with the animations off', () => {
    expect(show([150, 250], [160, 180])).toEqual([0, []]);
    expect(show([150, 250], [210, 230], { moves: false })).toEqual([60, []]);
    uiStore.animations = false;
    expect(show([150, 250], [210, 230])).toEqual([60, []]);
  });

  it('moves it to where a change of its room puts it, but not out of hiding', () => {
    const content = document.createElement('div');
    const at = (top: number, height = 500) => { content.getBoundingClientRect = () => ({ left: 0, top, height }) as DOMRect; };
    const change = (from: [number, number?], to: number) => { at(...from); const settle = new DiagramGlide().from(content); at(to); settle(); };
    change([-179], -12);
    expect(moves()).toEqual([[undefined, { translate: '0px -167px' }]]);
    change([0, 0], -12);
    change([-12], -12);
    expect(moves()).toHaveLength(1);
  });
});
