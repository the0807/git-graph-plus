import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { footerHeight } from '../footer-height';

describe('footerHeight', () => {
  let resized: () => void = () => {};
  const observed: Element[] = [];
  const disconnect = vi.fn();
  beforeEach(() => {
    observed.length = 0;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resized = callback; }
      observe(el: Element) { observed.push(el); }
      disconnect = disconnect;
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  function body(html: string): HTMLElement {
    const el = document.createElement('div');
    el.innerHTML = html;
    return el;
  }
  const size = (el: Element | null, height: number) => Object.defineProperty(el, 'offsetHeight', { value: height, configurable: true });
  const height = (el: HTMLElement) => el.style.getPropertyValue('--modal-footer-height');

  it('is that of the whole footer, and follows it', () => {
    const el = body('<div class="modal-footer"><div class="form-actions"></div></div>');
    size(el.querySelector('.modal-footer'), 90);
    size(el.querySelector('.form-actions'), 50);
    const action = footerHeight(el);
    expect(height(el)).toBe('90px');
    // A low window: the footer has no box of its own, and only the buttons stay.
    size(el.querySelector('.modal-footer'), 0);
    resized();
    expect(height(el)).toBe('50px');
    action.destroy();
    expect(disconnect).toHaveBeenCalled();
  });

  it('takes in a warning before the footer is told of its new size', async () => {
    const el = body('<div class="modal-footer"><div class="form-actions"></div></div>');
    const footer = el.firstElementChild!;
    size(footer, 50);
    const action = footerHeight(el);
    size(footer, 90);
    footer.prepend(document.createElement('p'));
    await vi.waitFor(() => expect(height(el)).toBe('90px'));
    action.destroy();
  });

  it('scrolls along when a warning takes room from the body, and back', () => {
    const el = body('<div class="modal-footer"></div>');
    const footer = el.firstElementChild;
    // As in a modal at its full height: 500px for both.
    Object.defineProperty(el, 'clientHeight', { get: () => 500 - parseFloat(height(el) || '0') });
    size(footer, 50);
    const action = footerHeight(el);
    expect(el.scrollTop).toBe(0);
    el.scrollTop = 100;
    size(footer, 92);
    resized();
    expect(el.scrollTop).toBe(142);
    size(footer, 50);
    resized();
    expect(el.scrollTop).toBe(100);
    action.destroy();
  });

  it('finds buttons that come later, and is nothing without any', async () => {
    const el = body('<p></p>');
    const action = footerHeight(el);
    expect(height(el)).toBe('0px');
    const buttons = body('<div class="form-actions"></div>').firstElementChild!;
    size(buttons, 44);
    el.append(buttons);
    await vi.waitFor(() => expect(height(el)).toBe('44px'));
    expect(observed).toContain(buttons);
    action.destroy();
  });
});
