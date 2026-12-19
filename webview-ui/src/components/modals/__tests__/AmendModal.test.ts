import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import AmendModal from '../AmendModal.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

const base = {
  hash: 'abcdef1234567890',
  message: 'fix: thing\n\nbody line',
  isPushed: false,
};

describe('AmendModal', () => {
  it('keeps the message by default, with the textarea readonly', async () => {
    const onAmend = vi.fn();
    const { container, getByText } = render(AmendModal, { ...base, onClose: () => {}, onAmend });
    const textarea = container.querySelector<HTMLTextAreaElement>('#amend-message')!;
    // readonly (not disabled) so a long kept message stays scrollable/readable.
    expect(textarea.readOnly).toBe(true);
    await fireEvent.click(getByText('Amend'));
    expect(onAmend).toHaveBeenCalledWith({ message: undefined, keepMessage: true, resetDate: false, resetAuthor: false, only: false, pushAfter: false });
  });

  it('amends with the edited message, which may not be empty, when keep is unchecked', async () => {
    const onAmend = vi.fn();
    const { container, getByText } = render(AmendModal, { ...base, onClose: () => {}, onAmend });
    const keep = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await fireEvent.click(keep);
    const textarea = container.querySelector<HTMLTextAreaElement>('#amend-message')!;
    expect(textarea.readOnly).toBe(false);
    await fireEvent.input(textarea, { target: { value: '' } });
    expect((getByText('Amend') as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.input(textarea, { target: { value: 'new message' } });
    await fireEvent.click(getByText('Amend'));
    expect(onAmend).toHaveBeenCalledWith({ message: 'new message', keepMessage: false, resetDate: false, resetAuthor: false, only: false, pushAfter: false });
  });

  it('passes each other option on its own', async () => {
    const onAmend = vi.fn();
    const { container, getByText } = render(AmendModal, { ...base, onClose: () => {}, onAmend });
    const options = ['resetDate', 'resetAuthor', 'only', 'pushAfter'];
    const off = Object.fromEntries(options.map(o => [o, false]));
    for (const [i, option] of options.entries()) {
      const box = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[i + 1]; // after keepMessage
      await fireEvent.click(box);
      await fireEvent.click(getByText('Amend'));
      expect(onAmend, option).toHaveBeenLastCalledWith({ message: undefined, keepMessage: true, ...off, [option]: true });
      await fireEvent.click(box);
    }
  });

  it('initializes options from defaultsStore', async () => {
    defaultsStore.current.amend = { keepMessage: false, resetDate: true, resetAuthor: false, only: false, pushAfter: true };
    const { container } = render(AmendModal, { ...base, onClose: () => {}, onAmend: () => {} });
    const textarea = container.querySelector<HTMLTextAreaElement>('#amend-message')!;
    // keepMessage: false → textarea should be editable (not readonly)
    expect(textarea.readOnly).toBe(false);
    // pushAfter: true → 5th checkbox (index 4) should be checked
    const checkboxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes[4]!.checked).toBe(true);
  });

  it('shows the pushed warning only when isPushed', () => {
    const { queryByRole, rerender } = render(AmendModal, { ...base, isPushed: false, onClose: () => {}, onAmend: () => {} });
    expect(queryByRole('alert')).toBeNull();
    rerender({ ...base, isPushed: true, onClose: () => {}, onAmend: () => {} });
    expect(queryByRole('alert')).not.toBeNull();
  });
});
