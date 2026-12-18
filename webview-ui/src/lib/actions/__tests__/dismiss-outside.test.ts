import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { dismissOutside as dismissAction } from '../dismiss-outside';

// Destroyed after each test, so window listeners don't pile up across tests.
const actions: Array<{ destroy(): void }> = [];
function dismissOutside(...args: Parameters<typeof dismissAction>) {
  const action = dismissAction(...args);
  actions.push(action);
  return action;
}

function setup() {
  document.body.innerHTML = '';
  const wrapper = document.createElement('div');
  const toggle = document.createElement('button');
  wrapper.appendChild(toggle);
  const outside = document.createElement('div');
  document.body.append(wrapper, outside);
  return { wrapper, toggle, outside };
}

describe('dismissOutside action', () => {
  let els: ReturnType<typeof setup>;
  beforeEach(() => { els = setup(); });
  afterEach(() => { for (const a of actions.splice(0)) a.destroy(); });

  it('closes on a mousedown outside and lets the event through', () => {
    const close = vi.fn();
    dismissOutside(els.wrapper, close);
    const onOutside = vi.fn();
    els.outside.addEventListener('mousedown', onOutside);

    const e = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    els.outside.dispatchEvent(e);

    expect(close).toHaveBeenCalledTimes(1);
    expect(onOutside).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(false);
  });

  it('closes when the window loses focus (a click outside the webview)', () => {
    const close = vi.fn();
    dismissOutside(els.wrapper, close);
    window.dispatchEvent(new Event('blur'));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes on a wheel outside without preventing the scroll', () => {
    const close = vi.fn();
    dismissOutside(els.wrapper, close);

    const e = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
    els.outside.dispatchEvent(e);

    expect(close).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(false);
  });

  it('closes even when an outside handler stops propagation', () => {
    const close = vi.fn();
    dismissOutside(els.wrapper, close);
    els.outside.addEventListener('mousedown', (e) => e.stopPropagation());

    els.outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    expect(close).toHaveBeenCalledTimes(1);
  });

  it('ignores presses and wheels inside the wrapper (toggle, dropdown list)', () => {
    const close = vi.fn();
    dismissOutside(els.wrapper, close);

    els.toggle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    els.toggle.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));

    expect(close).not.toHaveBeenCalled();
  });

  it('does nothing while closed (null callback) and follows updates', () => {
    const close = vi.fn();
    const action = dismissOutside(els.wrapper, null);
    els.outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(close).not.toHaveBeenCalled();

    action.update(close);
    els.outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(close).toHaveBeenCalledTimes(1);

    action.update(null);
    els.outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('stops listening on destroy', () => {
    const close = vi.fn();
    const action = dismissOutside(els.wrapper, close);
    action.destroy();

    els.outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    expect(close).not.toHaveBeenCalled();
  });
});
