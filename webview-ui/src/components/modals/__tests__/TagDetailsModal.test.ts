import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import TagDetailsModal from '../TagDetailsModal.svelte';

describe('TagDetailsModal', () => {
  it('shows the tag name, and no message box without a message', () => {
    const { container } = render(TagDetailsModal, { name: 'v2.0', onClose: vi.fn() });
    expect(container.querySelector('.modal-pill--tag')?.textContent).toContain('v2.0');
    expect(container.querySelector('.tag-details-message')).toBeNull();
  });

  it('shows the message textarea when message prop is set', () => {
    const { container } = render(TagDetailsModal, {
      name: 'v2.0',
      message: 'Release notes here',
      onClose: vi.fn(),
    });
    const ta = container.querySelector<HTMLTextAreaElement>('.tag-details-message');
    expect(ta).not.toBeNull();
    expect(ta!.value).toBe('Release notes here');
  });
});
