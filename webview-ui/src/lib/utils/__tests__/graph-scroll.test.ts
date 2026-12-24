import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { graphColumns, ROW_HEIGHT } from '../../graph-viewport';
import { uiStore } from '../../stores/ui.svelte';
import { GraphScroll } from '../graph-scroll.svelte';

const ROWS = 100;
let margins: number[];
let scroll: GraphScroll;
let el: HTMLDivElement;
let frames: FrameRequestCallback[];
const onFrame = vi.fn();
// happy-dom has no layout: the sizes are given.
const element = (sizes: Partial<Record<'clientHeight' | 'clientWidth' | 'offsetHeight', number>>) =>
  resize(document.createElement('div'), sizes);
function resize(target: HTMLDivElement, sizes: Record<string, number>): HTMLDivElement {
  for (const [name, value] of Object.entries(sizes)) Object.defineProperty(target, name, { configurable: true, value });
  return target;
}
const runFrames = () => { for (const run of frames.splice(0)) run(0); };

beforeEach(() => {
  frames = [];
  onFrame.mockClear();
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
  margins = Array.from({ length: ROWS }, () => 24);
  el = element({ clientHeight: 330, clientWidth: 800 });
  scroll = new GraphScroll({
    rowCount: () => ROWS, position: hash => (hash === 'gone' ? undefined : Number(hash)),
    columns: () => graphColumns(margins, 800, 345), leftMargin: () => margins, onFrame,
  });
  scroll.container = el;
  scroll.header = element({ offsetHeight: 30 });
  scroll.handleResize();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('GraphScroll', () => {
  it('takes the position once per frame, however many scroll events came', () => {
    el.scrollTop = 900;
    for (let i = 0; i < 5; i++) scroll.handleScroll();
    expect([frames.length, scroll.top]).toEqual([1, 0]);
    runFrames();
    expect([scroll.top, onFrame.mock.calls.length]).toEqual([900, 1]);
    scroll.handleScroll();
    scroll.dispose();
    expect(frames).toEqual([]);
  });

  it('centers a row below the header, and says when there is no layout to scroll', () => {
    expect(scroll.center('50')).toBe(true);
    expect(el.scrollTop).toBe(50 * ROW_HEIGHT + ROW_HEIGHT / 2 - 150);
    scroll.scrollIntoView('gone', 'center');
    expect(el.scrollTop).toBe(50 * ROW_HEIGHT + ROW_HEIGHT / 2 - 150);
    resize(el, { clientHeight: 0 });
    expect(scroll.center('10')).toBe(false);
  });

  it('brings the selected row back when the graph gets shorter over it, and only then', () => {
    uiStore.selectedCommitHash = '9';
    resize(el, { clientHeight: 180 });
    scroll.handleResize();
    expect(el.scrollTop).toBeGreaterThan(0);
    expect(10 * ROW_HEIGHT).toBeLessThanOrEqual(el.scrollTop + 150);

    el.scrollTop = 0;
    uiStore.selectedCommitHash = '60';
    resize(el, { clientHeight: 120 });
    scroll.handleResize();
    expect(el.scrollTop).toBe(0);
  });

  it('follows the messages sideways in a wide graph, on a vertical scroll only', () => {
    margins = Array.from({ length: ROWS }, (_, i) => 900 + i * 10);
    el.scrollLeft = 5;
    scroll.handleScroll();
    runFrames();
    expect(el.scrollLeft).toBe(5);
    el.scrollTop = 600;
    scroll.handleScroll();
    runFrames();
    const at20 = el.scrollLeft;
    expect(at20).toBeGreaterThan(500);
    el.scrollTop = 1200;
    scroll.handleScroll();
    runFrames();
    expect(el.scrollLeft).toBeGreaterThan(at20);
  });
});
