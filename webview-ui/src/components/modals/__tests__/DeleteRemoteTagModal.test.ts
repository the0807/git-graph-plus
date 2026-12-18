import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import DeleteRemoteTagModal from '../DeleteRemoteTagModal.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import { expectEnterDoesNotRun } from '../../../__tests__/enter-guard';

const baseProps = { tagName: 'v9.9', onClose: vi.fn(), onDelete: vi.fn() };

beforeEach(() => { i18n.setLocale('en'); });

describe('DeleteRemoteTagModal', () => {
  it('renders tag name in a danger pill, not inside the description HTML', () => {
    const { container } = render(DeleteRemoteTagModal, baseProps);
    expect(container.querySelector('.modal-context-card .modal-pill--danger')?.textContent).toContain('v9.9');
    expect(container.querySelector('.modal-desc')?.innerHTML).not.toContain('v9.9');
  });

  it('delete fires onDelete', async () => {
    const onDelete = vi.fn();
    const { container } = render(DeleteRemoteTagModal, { ...baseProps, onDelete });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onDelete).toHaveBeenCalled();
  });

  it('cancel fires onClose, not onDelete', async () => {
    const onClose = vi.fn();
    const onDelete = vi.fn();
    const { container } = render(DeleteRemoteTagModal, { ...baseProps, onClose, onDelete });
    await fireEvent.click(container.querySelectorAll('button')[0]);
    expect(onClose).toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });
});

describe('DeleteRemoteTagModal — Enter does not run it', () => {
  it('leaves the delete to a click', async () => {
    const action = vi.fn();
    const { container } = render(DeleteRemoteTagModal, { ...baseProps, onDelete: action });
    await expectEnterDoesNotRun(container, action);
  });
});
