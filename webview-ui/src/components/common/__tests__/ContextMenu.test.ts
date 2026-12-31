import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import ContextMenu from '../ContextMenu.svelte';

// Some tests shrink the window to check the menu stays inside it.
const { innerWidth, innerHeight } = window;
afterEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: innerWidth, writable: true, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: innerHeight, writable: true, configurable: true });
});

describe('ContextMenu', () => {
  it('renders one button per non-separator item', () => {
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose: vi.fn(),
      items: [
        { label: 'Open', action: vi.fn() },
        { label: 'Copy', action: vi.fn() },
        { label: 'Delete', action: vi.fn(), danger: true },
      ],
    });
    expect(container.querySelectorAll('button.menu-item').length).toBe(3);
  });

  it('renders separators as lines, not buttons', () => {
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose: vi.fn(),
      items: [
        { label: 'A', action: vi.fn() },
        { separator: true },
        { label: 'B', action: vi.fn() },
      ],
    });
    expect(container.querySelectorAll('button.menu-item').length).toBe(2);
    expect(container.querySelectorAll('[role="separator"]').length).toBe(1);
  });

  it('applies .danger class to items flagged danger', () => {
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose: vi.fn(),
      items: [
        { label: 'Safe', action: vi.fn() },
        { label: 'Wipe', action: vi.fn(), danger: true },
      ],
    });
    const danger = container.querySelector('button.menu-item.danger');
    expect(danger?.textContent?.trim()).toBe('Wipe');
  });

  it('clicking an item invokes its action and then onClose', async () => {
    const action = vi.fn();
    const onClose = vi.fn();
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose,
      items: [{ label: 'Run', action }],
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.menu-item')!);
    expect(action).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('disabled items render the disabled attribute (browser ignores their clicks)', () => {
    const action = vi.fn();
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose: vi.fn(),
      items: [{ label: 'Cannot', action, disabled: true }],
    });
    const btn = container.querySelector<HTMLButtonElement>('button.menu-item');
    expect(btn!.disabled).toBe(true);
  });

  it('Escape key triggers onClose', async () => {
    const onClose = vi.fn();
    render(ContextMenu, {
      x: 0, y: 0,
      onClose,
      items: [{ label: 'X', action: vi.fn() }],
    });
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('mousedown outside the menu triggers onClose', async () => {
    const onClose = vi.fn();
    render(ContextMenu, {
      x: 0, y: 0,
      onClose,
      items: [{ label: 'X', action: vi.fn() }],
    });
    // Click on document.body (which is outside the .context-menu element).
    await fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('mousedown inside the menu does NOT trigger onClose', async () => {
    const onClose = vi.fn();
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose,
      items: [{ label: 'X', action: vi.fn() }],
    });
    const menu = container.querySelector<HTMLDivElement>('.context-menu')!;
    await fireEvent.mouseDown(menu);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders submenu wrapper for items with children but does NOT eagerly render the submenu', () => {
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose: vi.fn(),
      items: [
        {
          label: 'More',
          action: vi.fn(),
          children: [
            { label: 'Sub A', action: vi.fn() },
            { label: 'Sub B', action: vi.fn() },
          ],
        },
      ],
    });
    expect(container.querySelector('.submenu-wrapper')).not.toBeNull();
    expect(container.querySelector('button.has-children')).not.toBeNull();
    // Submenu only appears on hover — confirm it is hidden initially.
    expect(container.querySelector('.submenu')).toBeNull();
  });

  it('renders item icon when icon prop is provided', () => {
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose: vi.fn(),
      items: [{ label: 'Copy', action: vi.fn(), icon: 'copy' }],
    });
    expect(container.querySelector('.menu-item .codicon-copy')).not.toBeNull();
  });

  it('renders child icons inside submenu items', async () => {
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose: vi.fn(),
      items: [
        {
          label: 'More',
          action: vi.fn(),
          children: [{ label: 'Sub', action: vi.fn(), icon: 'trash' }],
        },
      ],
    });
    const parent = container.querySelector<HTMLButtonElement>('button.has-children')!;
    await fireEvent.mouseEnter(parent);
    expect(container.querySelector('.submenu .codicon-trash')).not.toBeNull();
  });

  it('clamps adjustedX when menu would overflow the viewport right edge', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 800, writable: true, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 600, writable: true, configurable: true });
    // Stub getBoundingClientRect on the prototype BEFORE mount so the $effect
    // reads the overflowing size on its first run.
    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return { x: 0, y: 0, top: 0, left: 0, right: 200, bottom: 30, width: 200, height: 30, toJSON() {} };
    };
    try {
      const { container } = render(ContextMenu, {
        x: 750, y: 100,
        onClose: vi.fn(),
        items: [{ label: 'Open', action: vi.fn() }],
      });
      await new Promise(r => queueMicrotask(() => r(null)));
      const menu = container.querySelector<HTMLDivElement>('.context-menu')!;
      const left = parseFloat(menu.style.left);
      expect(left).toBeLessThanOrEqual(596);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
    }
  });

  it('clamps adjustedY when menu would overflow the viewport bottom', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 800, writable: true, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 600, writable: true, configurable: true });
    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return { x: 0, y: 0, top: 0, left: 0, right: 200, bottom: 300, width: 200, height: 300, toJSON() {} };
    };
    try {
      const { container } = render(ContextMenu, {
        x: 100, y: 580,
        onClose: vi.fn(),
        items: [{ label: 'Open', action: vi.fn() }],
      });
      await new Promise(r => queueMicrotask(() => r(null)));
      const menu = container.querySelector<HTMLDivElement>('.context-menu')!;
      const top = parseFloat(menu.style.top);
      expect(top).toBeLessThanOrEqual(296);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
    }
  });

  it('flips submenu to the left side when right would overflow', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 800, writable: true, configurable: true });
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose: vi.fn(),
      items: [
        { label: 'More', action: vi.fn(), children: [{ label: 'Sub', action: vi.fn() }] },
      ],
    });
    const parent = container.querySelector<HTMLButtonElement>('button.has-children')!;
    // Stub wrapper rect so right + 190 > 800
    const wrapper = parent.closest('.submenu-wrapper') as HTMLElement;
    wrapper.getBoundingClientRect = () => ({
      x: 0, y: 0, top: 0, left: 700, right: 700, bottom: 30, width: 100, height: 30, toJSON() {},
    });
    await fireEvent.mouseEnter(parent);
    const submenu = container.querySelector('.submenu');
    expect(submenu?.classList.contains('on-left')).toBe(true);
  });

  it('mouseleave from submenu-wrapper clears activeSubmenu', async () => {
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose: vi.fn(),
      items: [
        {
          label: 'More',
          action: vi.fn(),
          children: [{ label: 'Sub', action: vi.fn() }],
        },
      ],
    });
    const parent = container.querySelector<HTMLButtonElement>('button.has-children')!;
    await fireEvent.mouseEnter(parent);
    expect(container.querySelector('.submenu')).not.toBeNull();
    const wrapper = container.querySelector<HTMLDivElement>('.submenu-wrapper')!;
    await fireEvent.mouseLeave(wrapper);
    expect(container.querySelector('.submenu')).toBeNull();
  });

  it('clicking a submenu child invokes its action and closes the parent menu', async () => {
    const childAction = vi.fn();
    const onClose = vi.fn();
    const { container } = render(ContextMenu, {
      x: 0, y: 0,
      onClose,
      items: [
        {
          label: 'More',
          action: vi.fn(),
          children: [{ label: 'Sub', action: childAction }],
        },
      ],
    });
    // Open submenu by hovering the parent.
    const parent = container.querySelector<HTMLButtonElement>('button.has-children')!;
    await fireEvent.mouseEnter(parent);
    const child = container.querySelector<HTMLButtonElement>('.submenu .menu-item');
    expect(child).not.toBeNull();
    await fireEvent.click(child!);
    expect(childAction).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('adds the compact class only when compact is set', () => {
    const items = [{ label: 'A', action: vi.fn() }];
    const normal = render(ContextMenu, { x: 0, y: 0, onClose: vi.fn(), items });
    expect(normal.container.querySelector('.context-menu')!.classList.contains('compact')).toBe(false);
    const compact = render(ContextMenu, { x: 0, y: 0, onClose: vi.fn(), items, compact: true });
    expect(compact.container.querySelector('.context-menu')!.classList.contains('compact')).toBe(true);
  });

  it('closes when something outside it scrolls, is wheeled, or the window resizes or loses focus', async () => {
    const items = [{ label: 'A', action: vi.fn() }];
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    try {
      for (const fire of [
        () => fireEvent.scroll(outside),
        () => fireEvent.wheel(outside),
        () => fireEvent(window, new Event('resize')),
        // A click outside the webview (VS Code's editor, sidebar) only blurs the window.
        () => fireEvent(window, new Event('blur')),
      ]) {
        const onClose = vi.fn();
        const r = render(ContextMenu, { x: 0, y: 0, onClose, items });
        await fire();
        expect(onClose).toHaveBeenCalled();
        r.unmount();
      }
    } finally {
      outside.remove();
    }
  });

  it('stays open for a wheel over the menu itself', async () => {
    const onClose = vi.fn();
    const { container } = render(ContextMenu, { x: 0, y: 0, onClose, items: [{ label: 'A', action: vi.fn() }] });
    await fireEvent.wheel(container.querySelector('.context-menu')!);
    expect(onClose).not.toHaveBeenCalled();
  });

  describe('keyboard', () => {
    const tick2 = () => new Promise(r => setTimeout(r, 0));
    function setup(onClose = vi.fn()) {
      const sub1 = vi.fn();
      const utils = render(ContextMenu, {
        x: 0, y: 0, onClose,
        items: [
          { label: 'Open', action: vi.fn() },
          { label: 'Off', action: vi.fn(), disabled: true },
          { label: 'More', action: vi.fn(), children: [
            { label: 'Sub 1', action: sub1 },
            { label: 'Sub 2', action: vi.fn() },
          ] },
          { label: 'Last', action: vi.fn() },
        ],
      });
      const menu = utils.container.querySelector<HTMLElement>('.context-menu')!;
      const focused = () => (document.activeElement as HTMLElement | null)?.textContent?.trim();
      const key = (k: string) => fireEvent.keyDown(document.activeElement ?? menu, { key: k });
      return { ...utils, menu, focused, key, sub1 };
    }

    it('focuses the first item on open', () => {
      const { focused } = setup();
      expect(focused()).toBe('Open');
    });

    it('ArrowDown/ArrowUp move between enabled items and wrap; Home/End jump', async () => {
      const { focused, key } = setup();
      await key('ArrowDown');
      expect(focused()).toBe('More'); // skips the disabled item
      await key('ArrowDown');
      expect(focused()).toBe('Last');
      await key('ArrowDown');
      expect(focused()).toBe('Open');
      await key('ArrowUp');
      expect(focused()).toBe('Last');
      await key('Home');
      expect(focused()).toBe('Open');
      await key('End');
      expect(focused()).toBe('Last');
    });

    it('ArrowRight opens a submenu and focuses its first item; ArrowLeft/Escape return to the parent', async () => {
      const onClose = vi.fn();
      const { container, focused, key } = setup(onClose);
      await key('ArrowDown');
      await key('ArrowRight');
      await tick2();
      expect(container.querySelector('.submenu')).not.toBeNull();
      expect(focused()).toBe('Sub 1');
      await key('ArrowDown');
      expect(focused()).toBe('Sub 2');
      await key('ArrowLeft');
      await tick2();
      expect(container.querySelector('.submenu')).toBeNull();
      expect(focused()).toBe('More');

      await key('ArrowRight');
      await tick2();
      await key('Escape');
      await tick2();
      expect(container.querySelector('.submenu')).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
      await key('Escape');
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('goes into a submenu of a submenu and back, one level at a time', async () => {
      const [deep, onClose] = [vi.fn(), vi.fn()];
      const { container } = render(ContextMenu, { x: 0, y: 0, onClose, items: [
        { label: 'More', action: vi.fn(), children: [
          { label: 'Plain', action: vi.fn() },
          { label: 'Run', action: vi.fn(), children: [{ label: 'View', action: vi.fn() }, { label: 'Browse', action: deep }] },
        ] },
      ] });
      const focused = () => document.activeElement?.textContent?.trim();
      const key = async (k: string) => { await fireEvent.keyDown(document.activeElement!, { key: k }); await tick2(); };
      const open = () => container.querySelectorAll('.submenu').length;
      const seen: unknown[] = [];
      for (const k of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape', 'Escape']) {
        await key(k);
        seen.push([k, focused(), open()]);
      }
      expect(seen).toEqual([
        ['ArrowRight', 'Plain', 1], ['ArrowRight', 'Plain', 1], ['ArrowDown', 'Run', 1], ['ArrowRight', 'View', 2], ['ArrowDown', 'Browse', 2],
        ['ArrowLeft', 'Run', 1], ['ArrowRight', 'View', 2], ['Escape', 'Run', 1], ['Escape', 'More', 0],
      ]);
      expect(onClose).not.toHaveBeenCalled();
      // With the pointer: leaving the inner one keeps the outer one.
      await fireEvent.mouseEnter(container.querySelector('.has-children')!);
      const inner = container.querySelector<HTMLElement>('.submenu .submenu-wrapper')!;
      await fireEvent.mouseEnter(inner.querySelector('.has-children')!);
      expect(open()).toBe(2);
      await fireEvent.mouseLeave(inner);
      expect(open()).toBe(1);
      await fireEvent.mouseEnter(inner.querySelector('.has-children')!);
      await fireEvent.click(container.querySelectorAll('.submenu .submenu .menu-item')[1]);
      expect([deep.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
    });

    it('Enter on a submenu item runs it', async () => {
      const { key, sub1 } = setup();
      await key('ArrowDown');
      await key('ArrowRight');
      await tick2();
      (document.activeElement as HTMLButtonElement).click();
      expect(sub1).toHaveBeenCalled();
    });

    it('keeps its arrow keys from reaching window shortcuts', async () => {
      const windowKey = vi.fn();
      window.addEventListener('keydown', windowKey);
      const { key } = setup();
      await key('ArrowDown');
      window.removeEventListener('keydown', windowKey);
      expect(windowKey).not.toHaveBeenCalled();
    });

    it('returns focus to the element it was opened from', () => {
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      const { unmount } = setup();
      expect(document.activeElement).not.toBe(opener);
      unmount();
      expect(document.activeElement).toBe(opener);
      opener.remove();
    });

    it('does not pull focus back to the opener after the window loses focus', async () => {
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      const focusSpy = vi.spyOn(opener, 'focus');
      const { unmount } = setup();
      // Focus went to another part of VS Code: the frame keeps its activeElement
      // (the menu item), but focusing the opener would steal focus back.
      await fireEvent(window, new Event('blur'));
      unmount();
      expect(focusSpy).not.toHaveBeenCalled();
      opener.remove();
    });
  });
});

describe('ContextMenu below a button', () => {
  it('ends where the button does, but stays in the window', () => {
    const size = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 50));
    try {
      const left = (x: number) => render(ContextMenu, { x, y: 10, alignRight: true, items: [{ label: 'One', action: () => {} }], onClose: () => {} })
        .container.querySelector<HTMLElement>('.context-menu')!.style.left;
      expect([left(500), left(120)]).toEqual(['300px', '0px']);
    } finally {
      size.mockRestore();
    }
  });
});

describe('ContextMenu entries with a second line', () => {
  it('shows it below the label, and in full on hover', () => {
    const { container } = render(ContextMenu, { x: 0, y: 0, onClose: vi.fn(), items: [{ label: 'Rerun Job', detail: 'a long name', action: vi.fn() }, { label: 'Plain', action: vi.fn() }] });
    const items = [...container.querySelectorAll<HTMLElement>('.menu-item')];
    expect(items.map(i => i.querySelector('.menu-detail')?.textContent ?? null)).toEqual(['a long name', null]);
    expect(items.map(i => i.getAttribute('title'))).toEqual(['a long name', null]);
  });

  it('scrolls when it is taller than the window, with its submenu beside it', async () => {
    Object.defineProperty(window, 'innerHeight', { value: 300, writable: true, configurable: true });
    const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 40, 200, 500));
    try {
      const { container } = render(ContextMenu, {
        x: 0, y: 0, onClose: vi.fn(),
        items: [{ label: 'main', action: vi.fn(), children: [{ label: 'Checkout', action: vi.fn() }] }],
      });
      await vi.waitFor(() => expect(container.querySelector('.context-menu.tall')).not.toBeNull());
      await fireEvent.mouseEnter(container.querySelector('.has-children')!);
      const submenu = container.querySelector<HTMLElement>('.submenu')!;
      expect([submenu.style.position, submenu.style.top, submenu.style.left]).toEqual(['fixed', '35px', '210px']);
    } finally {
      box.mockRestore();
    }
  });
});
