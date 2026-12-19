import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import PushTagModal from '../PushTagModal.svelte';

const baseProps = {
  tagName: 'v1.0.0',
  remotes: [{ name: 'origin' }],
  initialRemote: 'origin',
  onClose: vi.fn(),
  onPush: vi.fn(),
};

describe('PushTagModal', () => {
  it('with a single remote, sends it without offering a choice', async () => {
    const onPush = vi.fn();
    const { container } = render(PushTagModal, { ...baseProps, onPush });
    expect(container.querySelector('.color-select-btn')).toBeNull();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush).toHaveBeenCalledWith('origin');
  });

  it('switching the remote in the dropdown changes the payload', async () => {
    const onPush = vi.fn();
    const { container } = render(PushTagModal, {
      ...baseProps,
      remotes: [{ name: 'origin' }, { name: 'fork' }],
      onPush,
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const opts = container.querySelectorAll<HTMLButtonElement>('.color-select-option');
    await fireEvent.click(Array.from(opts).find(o => o.textContent?.includes('fork'))!);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush).toHaveBeenCalledWith('fork');
  });

  it('renders the tag name in the context card', () => {
    const { container } = render(PushTagModal, baseProps);
    expect(container.querySelector('.modal-context-card')?.textContent).toContain('v1.0.0');
  });
});
