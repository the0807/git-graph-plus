import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import StashDropModal from '../StashDropModal.svelte';

const baseProps = {
  index: 0,
  message: 'WIP debugging',
  onClose: vi.fn(),
  onDrop: vi.fn(),
};

describe('StashDropModal', () => {
  it('renders the stash message in the confirmation', () => {
    const { container } = render(StashDropModal, baseProps);
    expect(container.textContent).toContain('WIP debugging');
  });

  it('shows stash@{n} for a stash without a message', () => {
    const { container } = render(StashDropModal, { ...baseProps, index: 2, message: '' });
    expect(container.querySelector('.modal-pill-text')?.textContent).toBe('stash@{2}');
  });
});
