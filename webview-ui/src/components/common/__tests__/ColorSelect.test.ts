import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import ColorSelect from '../ColorSelect.svelte';
import { tooltip } from '../../../lib/actions/tooltip';
import { BRANCH_MENU_LIMIT } from '../../../lib/branch-menu';
import { settle } from '../../../__tests__/host-reply';

const options = [
  { value: 'main', label: 'main', color: '#4caf50' },
  { value: 'feature/x', label: 'feature/x', color: '#2196f3' },
  { value: 'develop', label: 'develop', color: '#9c27b0' },
];

// A standalone node carrying a real tooltip, used to probe whether the global
// tooltip suppression is active while the dropdown is open.
function makeTooltipProbe(): HTMLButtonElement {
  const probe = document.createElement('button');
  document.body.appendChild(probe);
  tooltip(probe, 'probe tip');
  return probe;
}

function hoverProbe(probe: HTMLElement) {
  probe.dispatchEvent(new MouseEvent('mouseenter', { clientX: 10, clientY: 10, bubbles: true }));
}

describe('ColorSelect', () => {
  it('shows the hint of the chosen option on the button, and every one in the list', async () => {
    const hinted = [{ value: 'a', label: 'a', color: '', hint: 'host/a' }, { value: 'b', label: 'b', color: '', hint: 'host/b' }];
    const { container } = render(ColorSelect, { options: hinted, value: 'b', onChange: vi.fn() });
    const hints = (within: string) => [...container.querySelectorAll(`${within} .option-hint`)].map(el => el.textContent);
    expect(hints('.color-select-btn')).toEqual(['host/b']);
    await fireEvent.click(container.querySelector('.color-select-btn')!);
    expect(hints('.color-select-dropdown')).toEqual(['host/a', 'host/b']);
  });

  it('sizes the button from the longest options only when there are many', () => {
    const many = Array.from({ length: 3000 }, (_, i) => ({ value: `b${i}`, label: `b${i}`, color: '' }));
    many[1500].label = 'the-longest-branch-name';
    const { container } = render(ColorSelect, { options: many, value: 'b0', onChange: vi.fn() });
    const sized = [...container.querySelectorAll('.sizer-item')].map(el => el.textContent?.trim());
    expect(sized.length).toBeLessThan(100);
    expect(sized).toContain('the-longest-branch-name');
  });

  it('draws a part of a very long list, the chosen option first, and finds the rest by name', async () => {
    const many = Array.from({ length: 3000 }, (_, i) => ({ value: `b${i}`, label: `b${i}`, color: '' }));
    const onChange = vi.fn();
    const { container } = render(ColorSelect, { options: many, value: 'b2500', onChange });
    await fireEvent.click(container.querySelector('.color-select-btn')!);
    await settle();
    const shown = () => [...container.querySelectorAll('.color-select-option')].map(el => el.textContent?.trim());
    expect(shown()).toHaveLength(BRANCH_MENU_LIMIT);
    expect(shown()[0]).toBe('b2500');
    expect(container.querySelector('.dd-more')).not.toBeNull();
    const search = container.querySelector<HTMLInputElement>('.menu-search-input')!;
    expect(document.activeElement).toBe(search);
    await fireEvent.input(search, { target: { value: 'B2999' } });
    expect(shown()).toEqual(['b2999']);
    await fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('b2999');
    expect(container.querySelector('.color-select-dropdown')).toBeNull();
  });

  it('has no search box for a short list', async () => {
    const { container } = render(ColorSelect, { options, value: 'main', onChange: vi.fn() });
    await fireEvent.click(container.querySelector('.color-select-btn')!);
    expect(container.querySelector('.menu-search-input')).toBeNull();
  });

  it('shows the option matching `value` as the current selection', () => {
    const { container } = render(ColorSelect, {
      options, value: 'develop', onChange: vi.fn(),
    });
    const label = container.querySelector('.color-select-btn .label');
    expect(label?.textContent).toBe('develop');
  });

  it('falls back to the first option when value matches nothing', () => {
    const { container } = render(ColorSelect, {
      options, value: 'unknown', onChange: vi.fn(),
    });
    const label = container.querySelector('.color-select-btn .label');
    expect(label?.textContent).toBe('main');
  });

  it('does not render the dropdown until the button is clicked', () => {
    const { container } = render(ColorSelect, {
      options, value: 'main', onChange: vi.fn(),
    });
    expect(container.querySelector('.color-select-dropdown')).toBeNull();
  });

  it('clicking the button opens the dropdown with one row per option', async () => {
    const { container } = render(ColorSelect, {
      options, value: 'main', onChange: vi.fn(),
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const dropdown = container.querySelector('.color-select-dropdown');
    expect(dropdown).not.toBeNull();
    expect(dropdown!.querySelectorAll('.color-select-option').length).toBe(3);
  });

  it('selecting an option calls onChange and closes the dropdown', async () => {
    const onChange = vi.fn();
    const { container } = render(ColorSelect, {
      options, value: 'main', onChange,
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const opts = container.querySelectorAll<HTMLButtonElement>('.color-select-dropdown .color-select-option');
    await fireEvent.click(opts[1]); // feature/x
    expect(onChange).toHaveBeenCalledWith('feature/x');
    expect(container.querySelector('.color-select-dropdown')).toBeNull();
  });

  it('marks the currently-selected option with .selected inside the open dropdown', async () => {
    const { container } = render(ColorSelect, {
      options, value: 'feature/x', onChange: vi.fn(),
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const selected = container.querySelector('.color-select-dropdown .color-select-option.selected');
    expect(selected?.textContent).toContain('feature/x');
  });

  it('clicking outside the component closes the open dropdown', async () => {
    const { container } = render(ColorSelect, {
      options, value: 'main', onChange: vi.fn(),
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    expect(container.querySelector('.color-select-dropdown')).not.toBeNull();
    await fireEvent.mouseDown(document.body);
    expect(container.querySelector('.color-select-dropdown')).toBeNull();
  });

  it('opening a second ColorSelect closes the first', async () => {
    const first = render(ColorSelect, { options, value: 'main', onChange: vi.fn() });
    const second = render(ColorSelect, { options, value: 'main', onChange: vi.fn() });
    const btn1 = first.container.querySelector<HTMLButtonElement>('.color-select-btn')!;
    const btn2 = second.container.querySelector<HTMLButtonElement>('.color-select-btn')!;
    await fireEvent.click(btn1);
    await fireEvent.mouseDown(btn2);
    await fireEvent.click(btn2);
    expect(first.container.querySelector('.color-select-dropdown')).toBeNull();
    expect(second.container.querySelector('.color-select-dropdown')).not.toBeNull();
  });

  it('closes when the page around it scrolls, since the dropdown is fixed in place', async () => {
    const { container } = render(ColorSelect, { options, value: 'main', onChange: vi.fn() });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    await fireEvent.scroll(document.body);
    expect(container.querySelector('.color-select-dropdown')).toBeNull();
  });

  it('opens upward when there is no room below the button', async () => {
    const { container } = render(ColorSelect, { options, value: 'main', onChange: vi.fn() });
    const btn = container.querySelector<HTMLButtonElement>('.color-select-btn')!;
    const height = window.innerHeight;
    btn.getBoundingClientRect = () => ({ x: 10, y: height - 30, top: height - 30, bottom: height - 10, left: 10, right: 110, width: 100, height: 20, toJSON() {} });
    await fireEvent.click(btn);
    const style = container.querySelector<HTMLElement>('.color-select-dropdown')!.getAttribute('style')!;
    expect(style).toContain('bottom:');
    expect(document.querySelector('.color-select-dropdown')!.classList).toContain('motion-up');
    expect(style).not.toContain('top:');
  });

  it('closes the open dropdown when the window loses focus', async () => {
    const { container } = render(ColorSelect, {
      options, value: 'main', onChange: vi.fn(),
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    expect(container.querySelector('.color-select-dropdown')).not.toBeNull();
    // A click outside the webview (VS Code's editor, sidebar) only blurs the window.
    await fireEvent(window, new Event('blur'));
    expect(container.querySelector('.color-select-dropdown')).toBeNull();
  });

  it('suppresses hover tooltips while the dropdown is open', async () => {
    vi.useFakeTimers();
    const { container, unmount } = render(ColorSelect, { options, value: 'main', onChange: vi.fn() });
    try {
      const probe = makeTooltipProbe();
      await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
      hoverProbe(probe);
      vi.advanceTimersByTime(500);
      expect(document.body.querySelector('.vsg-tooltip')).toBeNull();
    } finally {
      unmount(); // releases the suppression held by the open dropdown
      vi.useRealTimers();
      document.body.innerHTML = '';
    }
  });

  it('re-enables hover tooltips after the dropdown closes', async () => {
    vi.useFakeTimers();
    const { container, unmount } = render(ColorSelect, { options, value: 'main', onChange: vi.fn() });
    try {
      const probe = makeTooltipProbe();
      const btn = container.querySelector<HTMLButtonElement>('.color-select-btn')!;
      await fireEvent.click(btn); // open
      await fireEvent.click(btn); // toggle closed
      hoverProbe(probe);
      vi.advanceTimersByTime(500);
      expect(document.body.querySelector('.vsg-tooltip')).not.toBeNull();
    } finally {
      unmount();
      vi.useRealTimers();
      document.body.innerHTML = '';
    }
  });

  it('renders the warning panel for the currently-selected option only when it carries warning text', () => {
    const optsWithWarn = [
      { value: 'safe', label: 'safe', color: '#4caf50' },
      { value: 'hard', label: 'hard', color: '#f44336', warning: 'Destructive — will discard changes' },
    ];
    const { container, rerender } = render(ColorSelect, {
      options: optsWithWarn, value: 'safe', onChange: vi.fn(),
    });
    expect(container.querySelector('.warning-message')).toBeNull();

    rerender({ options: optsWithWarn, value: 'hard', onChange: vi.fn() });
    const warn = container.querySelector('.warning-message');
    expect(warn?.textContent).toContain('Destructive');
  });

  it('opens at the chosen option with an arrow key and moves through the options', async () => {
    const onChange = vi.fn();
    const { container } = render(ColorSelect, { options, value: options[1].value, onChange });
    const btn = container.querySelector<HTMLButtonElement>('.color-select-btn')!;
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    await fireEvent.keyDown(btn, { key: 'ArrowDown' });
    await settle();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const opts = [...container.querySelectorAll<HTMLButtonElement>('.color-select-option')];
    expect(document.activeElement).toBe(opts[1]);
    expect(opts[1].getAttribute('aria-selected')).toBe('true');
    const list = container.querySelector<HTMLElement>('.color-select-dropdown')!;
    await fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(opts[2]);
    await fireEvent.keyDown(list, { key: 'Home' });
    expect(document.activeElement).toBe(opts[0]);
    await fireEvent.keyDown(list, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(opts[0]);
    await fireEvent.click(opts[0]);
    expect(onChange).toHaveBeenCalledWith(options[0].value);
  });
});

