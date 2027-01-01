import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import DetailsResizeHandle from '../DetailsResizeHandle.svelte';

describe('DetailsResizeHandle', () => {
  it('goes back to the default height on a double click', async () => {
    const onEnd = vi.fn();
    const { getByRole } = render(DetailsResizeHandle, { ratio: 0.3, min: 0.2, max: 0.8, initial: 0.5, label: 'Resize', onEnd });
    const handle = getByRole('separator', { name: 'Resize' });
    expect(handle.getAttribute('aria-valuenow')).toBe('30');
    await fireEvent.dblClick(handle);
    expect([handle.getAttribute('aria-valuenow'), onEnd.mock.calls.length]).toEqual(['50', 1]);
  });

  it('goes on from the height a panel happens to have where none is set', async () => {
    const view = document.createElement('div');
    document.body.append(view);
    vi.spyOn(view, 'clientHeight', 'get').mockReturnValue(1000);
    const { getByRole } = render(DetailsResizeHandle, { target: view, props: { ratio: null, min: 0.2, max: 0.8, initial: null, label: 'Resize' } });
    const handle = getByRole('separator');
    const panel = document.createElement('div');
    vi.spyOn(panel, 'offsetHeight', 'get').mockReturnValue(700);
    handle.after(panel);
    await fireEvent.focus(handle);
    expect(handle.getAttribute('aria-valuenow')).toBe('70');
    await fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(handle.getAttribute('aria-valuenow')).toBe('75');
    await fireEvent.keyDown(handle, { key: 'End' });
    expect(handle.getAttribute('aria-valuenow')).toBe('80');
    await fireEvent.dblClick(handle);
    expect(handle.getAttribute('aria-valuenow')).toBe('70');
  });
});
