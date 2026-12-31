import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import ColumnResizeHandle from '../ColumnResizeHandle.svelte';

describe('ColumnResizeHandle', () => {
  it('goes back to the default width on a double click', async () => {
    const onEnd = vi.fn();
    const { getByRole } = render(ColumnResizeHandle, { width: 420, initial: 300, min: 240, max: 900, column: 'left', label: 'Resize', onEnd });
    await fireEvent.dblClick(getByRole('separator'));
    expect(getByRole('separator').getAttribute('aria-valuenow')).toBe('300');
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('leaves the default width to a column that has no fixed one', async () => {
    const onEnd = vi.fn(), onReset = vi.fn();
    const { getByRole } = render(ColumnResizeHandle, { width: 420, min: 240, max: 900, column: 'right', label: 'Resize', onEnd, onReset });
    await fireEvent.dblClick(getByRole('separator'));
    expect(onReset).toHaveBeenCalledOnce();
    expect(onEnd).not.toHaveBeenCalled();
  });
});
