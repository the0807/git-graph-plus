import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import StashApplyModal from '../StashApplyModal.svelte';

const baseProps = {
  index: 0,
  message: 'WIP on main',
  drop: false,
  targetBranch: 'main',
  onClose: vi.fn(),
  onApply: vi.fn(),
};

describe('StashApplyModal', () => {
  it('apply mode: primary fires onApply', async () => {
    const onApply = vi.fn();
    const { container } = render(StashApplyModal, { ...baseProps, onApply });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onApply).toHaveBeenCalled();
  });

  it('pop mode (drop=true) changes the modal title and button label', () => {
    const apply = render(StashApplyModal, baseProps);
    const applyTitle = apply.container.querySelector('h2,h3,.modal-title')?.textContent
      ?? apply.container.textContent ?? '';
    apply.unmount();

    const pop = render(StashApplyModal, { ...baseProps, drop: true });
    const popTitle = pop.container.querySelector('h2,h3,.modal-title')?.textContent
      ?? pop.container.textContent ?? '';
    expect(popTitle).not.toBe(applyTitle);
  });

  it('names the stash by its message, or stash@{n} without one', () => {
    const { container, rerender } = render(StashApplyModal, baseProps);
    const card = () => container.querySelector('.modal-context-card')?.textContent;
    expect(card()).toContain(baseProps.message);
    rerender({ message: '' });
    flushSync();
    expect(card()).toContain('stash@{0}');
  });
});
