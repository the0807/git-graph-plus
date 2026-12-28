import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { uiStore } from '../../stores/ui.svelte';
import { modalMotion } from '../modal-motion';

describe('modalMotion', () => {
  let resized: () => void = () => {};
  const observe = vi.fn();
  const unobserve = vi.fn();
  const disconnect = vi.fn();
  let animations: Array<{ onfinish: (() => void) | null; currentTime: number; cancel: () => void; play: () => void }>;
  let animate: MockInstance<Element['animate']>;
  let overlay: HTMLElement;
  let dialog: HTMLElement;
  let action: { destroy(): void };

  function open(content = '') {
    overlay.innerHTML = `<div><div class="modal-body">${content}</div></div>`;
    dialog = overlay.firstElementChild as HTMLElement;
    // Only the dialog's heights are of interest here.
    Object.defineProperty(dialog.firstElementChild, 'scrollHeight', { value: 1 });
    action = modalMotion(dialog);
  }
  function size(height: number) {
    dialog.style.height = `${height}px`;
    resized();
  }
  const held = () => overlay.classList.contains('motion-hold');
  const heights = () => animate.mock.calls.map(call => (call[0] as Keyframe[]).map(frame => frame.height));
  /** What it waited for comes. */
  async function load() {
    dialog.querySelector('.motion-wait')!.remove();
    await Promise.resolve();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resized = callback; }
      observe = observe;
      unobserve = unobserve;
      disconnect = disconnect;
    });
    animations = [];
    animate = vi.spyOn(Element.prototype, 'animate').mockImplementation(() => {
      const animation = { onfinish: null, currentTime: 80, cancel: vi.fn(), play: vi.fn() };
      animations.push(animation);
      return animation as unknown as Animation;
    });
    overlay = document.createElement('div');
    document.body.append(overlay);
  });
  afterEach(() => {
    action.destroy();
    overlay.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    uiStore.animations = true;
  });

  it('opens at once with nothing to load, also while something is checked beside the buttons', () => {
    open('<div class="form-actions"><div class="motion-wait"></div></div>');
    expect(held()).toBe(false);
  });

  it('opens in full size with what soon comes', async () => {
    open('<p class="motion-wait"></p>');
    size(100);
    expect(held()).toBe(true);
    vi.advanceTimersByTime(80);
    await load();
    expect(held()).toBe(false);
    size(300);
    expect(heights()).toEqual([]);
    vi.advanceTimersByTime(100);
    size(350);
    expect(heights()).toEqual([['300px', '350px']]);
  });

  it('opens with the loading sign when it takes longer, and then grows', async () => {
    open('<p class="motion-wait"></p>');
    size(100);
    vi.advanceTimersByTime(200);
    expect(held()).toBe(false);
    await load();
    size(300);
    expect(heights()).toEqual([['100px', '300px']]);
  });

  it('goes on from the height it grew to, to what came meanwhile', () => {
    open();
    size(100);
    size(300);
    expect(unobserve).toHaveBeenCalledOnce();
    animations[0].onfinish!();
    expect(observe).toHaveBeenCalledTimes(2);
    size(400);
    expect(heights()).toEqual([['100px', '300px'], ['300px', '400px']]);
  });

  it('is there at once while the pointer is down, with the window and with motion off', () => {
    open();
    size(100);
    dialog.dispatchEvent(new Event('pointerdown'));
    size(120);
    window.dispatchEvent(new Event('pointerup'));
    vi.stubGlobal('innerHeight', window.innerHeight + 50);
    size(150);
    uiStore.animations = false;
    size(200);
    expect(heights()).toEqual([]);
    uiStore.animations = true;
    size(210);
    expect(heights()).toEqual([['200px', '210px']]);
  });

  it('uncovers a new warning as it grows, but not one that changes on the way', async () => {
    open('<div class="modal-footer"><div class="form-actions"></div></div>');
    const footer = dialog.querySelector<HTMLElement>('.modal-footer')!;
    const footerSize = (value: number) => Object.defineProperty(footer, 'offsetHeight', { value, configurable: true });
    footerSize(50);
    size(200);
    footerSize(90);
    size(240);
    expect(animate.mock.calls.map(call => (call[0] as Keyframe[])[0])).toEqual([{ clipPath: 'inset(40px 0 0)' }, { height: '200px' }]);
    expect(animate.mock.contexts[0]).toBe(footer);
    expect(animations[0].cancel).not.toHaveBeenCalled();
    footer.append(document.createElement('p'));
    await vi.waitFor(() => expect(animations[0].cancel).toHaveBeenCalledOnce());
  });

  it('moves to a new width with the height', () => {
    open();
    dialog.style.width = '480px';
    size(200);
    dialog.style.width = '760px';
    size(300);
    expect(animate.mock.calls.at(-1)![0]).toEqual([{ height: '200px', width: '480px' }, { height: '300px', width: '760px' }]);
  });

  describe('when its content changes on the way', () => {
    /** Growing from 200 to 300, it is at 250 now, and without that move at `end`. */
    async function changeOnTheWay(end: number) {
      open();
      size(200);
      size(300);
      dialog.style.height = '250px';
      vi.mocked(animations.at(-1)!.cancel).mockImplementation(() => { dialog.style.height = `${end}px`; });
      dialog.append(document.createElement('p'));
      await Promise.resolve();
    }
    const moves = () => animate.mock.calls.filter(call => (call[0] as Keyframe[])[0].height).map(call => (call[0] as Keyframe[]).map(frame => frame.height));

    it('goes on from there to the new size', async () => {
      await changeOnTheWay(400);
      expect(moves()).toEqual([['200px', '300px'], ['250px', '400px']]);
    });

    it('starts from the width it had, which the change has replaced already', async () => {
      open();
      dialog.style.width = '480px';
      size(200);
      size(300);
      dialog.style.width = '760px';
      dialog.append(document.createElement('p'));
      await Promise.resolve();
      expect(animate.mock.calls.at(-1)![0]).toEqual([{ height: '300px', width: '480px' }, { height: '300px', width: '760px' }]);
    });

    it('goes on as it was when the size stays the same', async () => {
      await changeOnTheWay(300);
      expect(moves()).toEqual([['200px', '300px']]);
      expect(animations.at(-1)!.play).toHaveBeenCalledOnce();
      expect(animations.at(-1)!.currentTime).toBe(80);
    });
  });

  it('stops when the modal closes on the way', () => {
    open();
    size(100);
    size(300);
    action.destroy();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(animations[0].onfinish).toBeNull();
  });
});
