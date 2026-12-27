import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import PipelineList from '../PipelineList.svelte';

describe('PipelineList', () => {
  const show = (focusOnly: boolean) => {
    const onSelect = vi.fn();
    const { container } = render(PipelineList, { runs: [run(3), run(2), run(1)], selectedId: '3', focusOnly, onSelect, onReveal: vi.fn() });
    return { onSelect, rows: [...container.querySelectorAll<HTMLElement>('.run')] };
  };

  it('picks the run the arrows, Home and End go to', async () => {
    const { rows, onSelect } = show(false);
    await fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    await fireEvent.keyDown(rows[1], { key: 'End' });
    await fireEvent.keyDown(rows[2], { key: 'Home' });
    expect(onSelect.mock.calls.flat()).toEqual(['2', '1', '3']);
  });

  it('only moves the focus where a picked run takes the place of the list', async () => {
    const { rows, onSelect } = show(true);
    rows[0].focus();
    await fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rows[1]);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
