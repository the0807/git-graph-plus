import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import NoRemotesErrorModal from '../NoRemotesErrorModal.svelte';

const baseProps = { onClose: vi.fn(), onAddRemote: vi.fn() };

describe('NoRemotesErrorModal', () => {
  it('primary button fires onAddRemote', async () => {
    const onAddRemote = vi.fn();
    const { container } = render(NoRemotesErrorModal, { ...baseProps, onAddRemote });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onAddRemote).toHaveBeenCalled();
  });
});
