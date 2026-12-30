import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { graphColumns, rowHeight } from '../../graph-viewport';
import { graphViewStore } from '../../stores/graph-view';
import { uiStore } from '../../stores/ui.svelte';
import { GraphScroll } from '../graph-scroll.svelte';

const ROWS = 100;
let margins: number[];
let pinnedRows = 0;
let scroll: GraphScroll;
let el: HTMLDivElement;
let frames: FrameRequestCallback[];
const onFrame = vi.fn();
const onLeave = vi.fn(() => { following = false; });
let following = true;
// happy-dom has no layout: the sizes are given.
const element = (sizes: Partial<Record<'clientHeight' | 'clientWidth' | 'offsetHeight', number>>) =>
  resize(document.createElement('div'), sizes);
function resize(target: HTMLDivElement, sizes: Record<string, number>): HTMLDivElement {
  for (const [name, value] of Object.entries(sizes)) Object.defineProperty(target, name, { configurable: true, value });
  return target;
}
const runFrames = (now = 0) => { for (const run of frames.splice(0)) run(now); };
/** Let a jump glide to its end. */
const finishGlide = () => { runFrames(0); runFrames(1000); };

beforeEach(() => {
  frames = [];
  pinnedRows = 0;
  following = true;
  onFrame.mockClear();
  onLeave.mockClear();
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
  margins = Array.from({ length: ROWS }, () => 24);
  el = element({ clientHeight: 330, clientWidth: 800 });
  scroll = new GraphScroll({
    rowCount: () => ROWS, hashAt: String, position: hash => (hash === 'gone' ? undefined : Number(hash)),
    columns: () => graphColumns(margins, 800, 345), leftMargin: () => margins, pinnedRows: () => pinnedRows, onFrame,
    following: () => following, onLeave,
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
    finishGlide();
    expect(el.scrollTop).toBe(50 * rowHeight() + rowHeight() / 2 - 150);
    scroll.scrollIntoView('gone', 'center');
    expect(el.scrollTop).toBe(50 * rowHeight() + rowHeight() / 2 - 150);
    resize(el, { clientHeight: 0 });
    expect(scroll.center('10')).toBe(false);
  });

  it('keeps a row clear of the pinned one above it, which itself is always in view', () => {
    pinnedRows = 1;
    const row = rowHeight();
    el.scrollTop = scroll.top = 20 * row;
    // Row 20 is beneath the pinned one.
    expect([0, 19, 20, 21].map(i => scroll.isOffscreen(i))).toEqual([false, true, true, false]);
    // Room for three rows above it, below the pinned one.
    scroll.scrollIntoView('20', 'edge');
    expect(el.scrollTop).toBe(16 * row);
    scroll.center('90');
    finishGlide();
    // In the middle of what the pinned row leaves.
    expect(el.scrollTop).toBe(90 * row + row / 2 - 150 - row / 2);
  });

  it('goes to the saved place with the first rows', () => {
    graphViewStore.anchor = { hash: '40', offset: 7 };
    scroll.notePlace();
    scroll.keepPlace([]);
    expect([el.scrollTop, scroll.top]).toEqual([40 * rowHeight() + 7, 40 * rowHeight() + 7]);
  });

  it('goes straight to near a far row and glides the rest, from the side it came from', () => {
    const target = (row: number) => row * rowHeight() + rowHeight() / 2 - 150;
    scroll.center('90');
    expect(el.scrollTop).toBe(target(90) - 480);
    runFrames(0);
    runFrames(100);
    expect(el.scrollTop).toBeGreaterThan(target(90) - 480);
    expect(el.scrollTop).toBeLessThan(target(90));
    runFrames(500);
    expect([el.scrollTop, frames.length]).toEqual([target(90), 0]);
    scroll.center('20');
    expect(el.scrollTop).toBe(target(20) + 480);
    finishGlide();
    // A row closer than that is glided to from where the graph is.
    scroll.center('26');
    expect(el.scrollTop).toBe(target(20));
  });

  it('leaves the graph where the user scrolls it during a glide', () => {
    scroll.center('90');
    runFrames(0);
    el.scrollTop = 600;
    runFrames(100);
    expect([el.scrollTop, frames.length]).toEqual([600, 0]);
  });

  it('ends a glide for the next jump or arrow key', () => {
    scroll.center('90');
    scroll.scrollIntoView('10', 'edge');
    const at = el.scrollTop;
    finishGlide();
    expect(el.scrollTop).toBe(at);
  });

  it('brings the selected row back when the graph gets shorter over it, and only then', () => {
    uiStore.selectedCommitHash = '9';
    resize(el, { clientHeight: 180 });
    scroll.handleResize();
    expect(el.scrollTop).toBeGreaterThan(0);
    expect(10 * rowHeight()).toBeLessThanOrEqual(el.scrollTop + 150);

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

  describe('with the messages followed', () => {
    const scrollBy = (down: number, right = 0) => {
      el.scrollTop += down;
      el.scrollLeft += right;
      scroll.handleScroll();
      runFrames();
    };
    beforeEach(() => { margins = Array.from({ length: ROWS }, (_, i) => 900 + i * 10); scrollBy(600); });

    it('stops once the user scrolls sideways, and stays there', () => {
      const at = el.scrollLeft;
      scrollBy(0, -30);
      scrollBy(0, -30);
      expect(onLeave).toHaveBeenCalledTimes(1);
      scrollBy(300);
      expect(el.scrollLeft).toBe(at - 60);
    });

    it('goes on when a scroll down strays a little', () => {
      for (let i = 0; i < 10; i++) scrollBy(30, -20);
      expect(onLeave).not.toHaveBeenCalled();
    });

    it('moves back to the messages when it is asked to again', () => {
      const at = el.scrollLeft;
      scrollBy(0, -500);
      following = true;
      scroll.follow();
      expect(el.scrollLeft).toBeLessThan(at);
      runFrames(0);
      // Its own way there is no scroll of the user.
      scroll.handleScroll();
      runFrames(100);
      runFrames(1000);
      expect(el.scrollLeft).toBe(at);
      expect(onLeave).toHaveBeenCalledTimes(1);
    });
  });
});
