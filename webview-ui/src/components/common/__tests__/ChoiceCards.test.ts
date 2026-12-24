import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import ChoiceCards from '../ChoiceCards.svelte';

const options = [
  { value: 'a', icon: 'codicon-repo', title: 'A', detail: 'first' },
  { value: 'b', icon: 'codicon-globe', title: 'B', detail: 'second', disabled: true },
  { value: 'c', icon: 'codicon-add', title: 'C', flag: '-c', detail: 'third' },
];

describe('ChoiceCards', () => {
  it('marks the chosen card and reports a click', async () => {
    const onChange = vi.fn();
    const { container } = render(ChoiceCards, { options, value: 'a', onChange, ariaLabel: 'Pick' });
    expect(container.querySelector('[role="radiogroup"]')!.getAttribute('aria-label')).toBe('Pick');
    expect(container.querySelector('[data-value="a"]')!.getAttribute('aria-checked')).toBe('true');
    expect(container.querySelector('[data-value="c"] .modal-flag-badge')!.textContent).toBe('-c');
    await fireEvent.click(container.querySelector('[data-value="c"]')!);
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('moves with the arrow keys, skipping a disabled card', async () => {
    const onChange = vi.fn();
    const { container } = render(ChoiceCards, { options, value: 'a', onChange, ariaLabel: 'Pick' });
    await fireEvent.keyDown(container.querySelector('[role="radiogroup"]')!, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('can always be reached with Tab: on the picked card, else on the first enabled one', () => {
    const stops = (value: string, list = options) => {
      const { container, unmount } = render(ChoiceCards, { options: list, value, onChange: vi.fn(), ariaLabel: 'Pick' });
      const found = [...container.querySelectorAll<HTMLElement>('[tabindex="0"]')].map(card => card.dataset.value);
      unmount();
      return found;
    };
    expect(stops('c')).toEqual(['c']);
    expect(stops('none')).toEqual(['a']);
    expect(stops('b')).toEqual(['a']);
  });
});
