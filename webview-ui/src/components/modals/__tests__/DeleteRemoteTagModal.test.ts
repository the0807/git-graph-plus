import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import DeleteRemoteTagModal from '../DeleteRemoteTagModal.svelte';

const baseProps = { tagName: 'v9.9', onClose: vi.fn(), onDelete: vi.fn() };

describe('DeleteRemoteTagModal', () => {
  it('renders tag name in a danger pill, not inside the description HTML', () => {
    const { container } = render(DeleteRemoteTagModal, baseProps);
    expect(container.querySelector('.modal-context-card .modal-pill--danger')?.textContent).toContain('v9.9');
    expect(container.querySelector('.modal-desc')?.innerHTML).not.toContain('v9.9');
  });
});
