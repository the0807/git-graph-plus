import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import AbortConfirmModal from '../AbortConfirmModal.svelte';

const baseProps = { operation: 'rebase' as const, onClose: vi.fn(), onConfirm: vi.fn() };

describe('AbortConfirmModal', () => {
  it('renders the operation name into the body', () => {
    const { container } = render(AbortConfirmModal, { ...baseProps, operation: 'am' });
    expect(container.querySelector('.modal-desc')?.textContent).toContain('git am');
  });
});
