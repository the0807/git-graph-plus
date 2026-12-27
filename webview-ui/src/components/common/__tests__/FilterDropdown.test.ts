import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import FilterDropdown from '../FilterDropdown.svelte';

const items = createRawSnippet(() => ({ render: () => '<button class="dd-item">One</button>' }));
const props = (over: Record<string, unknown> = {}) => ({
  open: false, icon: 'codicon-list-filter', label: 'Source', active: false, tooltip: 'Filter', children: items, ...over,
});

describe('FilterDropdown', () => {
  it('opens its menu from the button', async () => {
    const { container } = render(FilterDropdown, props());
    expect(container.querySelector('.dropdown')).toBeNull();
    await fireEvent.click(container.querySelector('.filter-btn')!);
    expect(container.querySelector('.dropdown .dd-item')!.textContent).toBe('One');
  });

  it('opens its menu below the button, on the side with room for it', async () => {
    const at = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
    vi.stubGlobal('innerWidth', 320);
    try {
      const open = async (left: number, over = {}) => {
        at.mockReturnValue({ left, right: left + 50 } as DOMRect);
        const view = render(FilterDropdown, props(over));
        await fireEvent.click(view.container.querySelector('.filter-btn')!);
        const { style } = view.container.querySelector<HTMLElement>('.dropdown')!;
        return { view, place: () => [style.left, style.right] };
      };
      // Room to the left; only to the right; not enough on either side.
      for (const [left, place] of [[250, ['', '0px']], [60, ['0px', '']], [130, ['-18px', '']]] as const) {
        const { view, place: actual } = await open(left);
        expect(actual()).toEqual(place);
        view.unmount();
      }
      const fromLeft = await open(100, { fromLeft: true });
      expect(fromLeft.place()).toEqual(['0px', '']);
      fromLeft.view.unmount();
      // A choice makes the button wider to the left: the menu stays.
      const { view, place } = await open(250);
      at.mockReturnValue({ left: 230, right: 310 } as DOMRect);
      await view.rerender({ open: true, active: true, count: 1 });
      expect(place()).toEqual(['', '10px']);
    } finally {
      at.mockRestore();
      width.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('tells assistive tech that the button opens a menu, and whether it is open', async () => {
    const { container } = render(FilterDropdown, props());
    const btn = container.querySelector('.filter-btn')!;
    expect(btn.getAttribute('aria-haspopup')).toBe('true');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    await fireEvent.click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the picked count only while the filter is set', () => {
    const idle = render(FilterDropdown, props({ count: 2 }));
    expect(idle.container.querySelector('.filter-count')).toBeNull();
    idle.unmount();
    const set = render(FilterDropdown, props({ active: true, count: 2 }));
    expect(set.container.querySelector('.filter-btn')!.classList.contains('active')).toBe(true);
    expect(set.container.querySelector('.filter-count')!.textContent).toBe('2');
  });

  it('without room for its label, still says it and shows the count', () => {
    const { container } = render(FilterDropdown, props({ label: 'Status', active: true, count: 2, compact: true }));
    const button = container.querySelector('.filter-btn')!;
    expect([button.textContent!.trim(), button.getAttribute('aria-label')]).toEqual(['2', 'Status 2']);
  });

  it('without room for its label, shows its icon and that it opens a menu', () => {
    const { container } = render(FilterDropdown, props({ icon: 'codicon-tag', compact: true }));
    expect(container.querySelectorAll('.filter-btn > .codicon-tag, .filter-btn > .codicon-chevron-down')).toHaveLength(2);
  });

  it('moves with the arrows, and gives the focus back on Escape', async () => {
    const { container } = render(FilterDropdown, props({ children: createRawSnippet(() => ({ render: () => '<div><input><button>One</button><button>Two</button></div>' })) }));
    const button = container.querySelector<HTMLElement>('.filter-btn')!;
    await fireEvent.click(button);
    const [one, two] = container.querySelectorAll<HTMLElement>('.dropdown button');
    const input = container.querySelector<HTMLElement>('.dropdown input')!;
    input.focus();
    await fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(one);
    await fireEvent.keyDown(one, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(two);
    await fireEvent.keyDown(two, { key: 'Escape' });
    expect(document.activeElement).toBe(button);
  });
});
