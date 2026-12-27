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

  it('keeps a menu wider than the room left of its button on screen', async () => {
    const at = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    const right = async (left: number) => {
      at.mockReturnValue({ left } as DOMRect);
      const { container, unmount } = render(FilterDropdown, props());
      await fireEvent.click(container.querySelector('.filter-btn')!);
      const { right: value } = container.querySelector<HTMLElement>('.dropdown')!.style;
      unmount();
      return value;
    };
    expect([await right(-60), await right(30)]).toEqual(['-68px', '0px']);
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
});
