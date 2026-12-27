import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import ConflictStatus from '../ConflictStatus.svelte';
import StagedStatus from '../StagedStatus.svelte';

// The wait and the result share their keyframes: on the same element the
// result would not fade in.
describe('status beside the buttons of a modal', () => {
  const status = (container: HTMLElement) => container.querySelector('.modal-status')!;

  it('gives the result of the conflict check an element of its own', async () => {
    const { container, rerender } = render(ConflictStatus, { prediction: null, operation: 'merge' });
    const wait = status(container);
    expect(wait.classList).toContain('motion-wait');
    await rerender({ prediction: { hasConflict: false, files: [] } });
    expect(status(container)).not.toBe(wait);
    expect([...status(container).classList]).toEqual(expect.arrayContaining(['motion-content', 'is-success']));
  });

  it('does so for the staged changes, but not when only the note changes', async () => {
    const { container, rerender } = render(StagedStatus, { stagedCount: null });
    const wait = status(container);
    expect(wait.classList).toContain('motion-wait');
    await rerender({ stagedCount: 2 });
    const result = status(container);
    expect(result).not.toBe(wait);
    expect(result.classList).toContain('motion-content');
    await rerender({ stagedCount: 2, note: { icon: 'info', text: 'note' } });
    expect(status(container)).toBe(result);
  });
});
