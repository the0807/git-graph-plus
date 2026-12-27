import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import FilterOption from '../FilterOption.svelte';

const label = createRawSnippet(() => ({ render: () => '<span>origin</span>' }));

describe('FilterOption', () => {
  it('is a toggle button with a drawn check, not a checkbox nested in a button', () => {
    const { container } = render(FilterOption, { checked: true, onclick: vi.fn(), children: label });
    const btn = container.querySelector('button.dd-item')!;
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.classList.contains('active')).toBe(true);
    expect(btn.querySelector('.dd-check.checked')).not.toBeNull();
    expect(btn.querySelector('input')).toBeNull();
    expect(btn.textContent).toContain('origin');
  });

  it('shows the unpicked state and reports clicks', async () => {
    const onclick = vi.fn();
    const { container } = render(FilterOption, { checked: false, onclick, children: label });
    const btn = container.querySelector('button.dd-item')!;
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(btn.querySelector('.dd-check.checked')).toBeNull();
    await fireEvent.click(btn);
    expect(onclick).toHaveBeenCalledTimes(1);
  });

  it('says the whole name in a tooltip only when it is cut', async () => {
    vi.useFakeTimers();
    onTestFinished(() => { vi.useRealTimers(); });
    const { container } = render(FilterOption, { checked: false, onclick: () => {}, name: 'feature/long' });
    const name = container.querySelector('.truncate')!;
    const widths = (scrollWidth: number) => Object.defineProperties(name, { scrollWidth: { value: scrollWidth, configurable: true }, clientWidth: { value: 100, configurable: true } });
    widths(100);
    const hover = async () => {
      await fireEvent.mouseEnter(container.querySelector('.dd-item')!);
      vi.advanceTimersByTime(600);
      const text = document.querySelector('.vsg-tooltip')?.textContent;
      await fireEvent.mouseLeave(container.querySelector('.dd-item')!);
      return text;
    };
    expect(await hover()).toBeUndefined();
    widths(300);
    expect(await hover()).toBe('feature/long');
  });
});
