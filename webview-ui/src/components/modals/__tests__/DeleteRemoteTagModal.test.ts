import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import DeleteRemoteTagModal from '../DeleteRemoteTagModal.svelte';
import { setRemotes, pickRemote } from './tag-remotes.helpers';

const baseProps = { tagName: 'v9.9', onClose: vi.fn(), onDelete: vi.fn() };

describe('DeleteRemoteTagModal', () => {
  it('renders tag name in a danger pill, not inside the description HTML', () => {
    const { container } = render(DeleteRemoteTagModal, baseProps);
    expect(container.querySelector('.modal-context-card .modal-pill--danger')?.textContent).toContain('v9.9');
    expect(container.querySelector('.modal-desc')?.innerHTML).not.toContain('v9.9');
  });

  it('deletes from the remote git pushes to, another one, or all, and says which', async () => {
    setRemotes(['origin', 'fork'], 'fork');
    const onDelete = vi.fn();
    const { container } = render(DeleteRemoteTagModal, { ...baseProps, onDelete });
    const submit = () => fireEvent.click(container.querySelector('.danger-btn')!);
    expect(container.querySelector('.modal-desc')!.textContent).toContain("'fork'");
    await submit();
    await pickRemote(container, 'origin');
    await submit();
    await pickRemote(container, 'All remotes');
    expect(container.querySelector('.modal-desc')!.textContent).toContain('all remotes');
    await submit();
    expect(onDelete.mock.calls).toEqual([['fork'], ['origin'], [undefined]]);
  });

  it('names the only remote without asking', () => {
    setRemotes(['company']);
    const { container } = render(DeleteRemoteTagModal, baseProps);
    expect(container.querySelector('.color-select')).toBeNull();
    expect(container.querySelector('.modal-desc')!.textContent).toContain("'company'");
  });
});
