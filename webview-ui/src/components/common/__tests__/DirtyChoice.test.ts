import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import DirtyChoice from '../DirtyChoice.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';

beforeEach(() => { i18n.setLocale('en'); });

const values = (c: HTMLElement) => [...c.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map(r => r.value);

describe('DirtyChoice', () => {
  it('offers stash and discard, and keep only when allowed', () => {
    expect(values(render(DirtyChoice, { value: 'stash', onChange: vi.fn(), name: 'a' }).container)).toEqual(['stash', 'discard']);
    expect(values(render(DirtyChoice, { value: 'keep', onChange: vi.fn(), name: 'b', allowKeep: true }).container)).toEqual(['keep', 'stash', 'discard']);
  });

  it('reports a pick, and warns while discard is chosen', async () => {
    const onChange = vi.fn();
    const { container, rerender } = render(DirtyChoice, { value: 'keep', onChange, name: 'c', allowKeep: true });
    expect(container.querySelector('.modal-warning')).toBeNull();
    await fireEvent.change(container.querySelector<HTMLInputElement>('input[value="discard"]')!);
    expect(onChange).toHaveBeenCalledWith('discard');
    await rerender({ value: 'discard', onChange, name: 'c', allowKeep: true });
    expect(container.querySelector('.modal-warning')).not.toBeNull();
  });
});
