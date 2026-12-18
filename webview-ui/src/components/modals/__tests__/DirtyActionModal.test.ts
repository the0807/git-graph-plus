import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import DirtyActionModal from '../DirtyActionModal.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

beforeEach(() => { i18n.setLocale('en'); });

describe('DirtyActionModal', () => {
  it('renders the stash/discard choices (no keep: the action needs a clean tree) and the confirm label', async () => {
    const { container, getByText } = render(DirtyActionModal, {
      title: 'Interactive Rebase', confirmLabel: 'Rebase',
      onConfirm: vi.fn(), onClose: vi.fn(),
    });
    await tick();
    expect(container.querySelectorAll('input[type="radio"]').length).toBe(2);
    expect(getByText('Rebase')).toBeTruthy();
  });

  it('starts on discard when that is the saved default, and confirms with it', async () => {
    defaultsStore.current.checkout.dirty = 'discard';
    const onConfirm = vi.fn();
    const { container } = render(DirtyActionModal, {
      title: 'Interactive Rebase', confirmLabel: 'Rebase',
      onConfirm, onClose: vi.fn(),
    });
    await tick();
    expect(container.querySelector<HTMLInputElement>('input[value="discard"]')!.checked).toBe(true);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.form-actions .danger-btn')!);
    expect(onConfirm).toHaveBeenCalledWith({ localChanges: 'discard' });
  });

  it('confirms with the stash payload when stash is selected', async () => {
    // From discard, so choosing stash actually changes the choice.
    defaultsStore.current.checkout.dirty = 'discard';
    const onConfirm = vi.fn();
    const { container, getByText } = render(DirtyActionModal, {
      title: 'Interactive Rebase', confirmLabel: 'Rebase',
      onConfirm, onClose: vi.fn(),
    });
    await tick();
    const stash = container.querySelector<HTMLInputElement>('input[value="stash"]')!;
    await fireEvent.change(stash);
    await fireEvent.click(getByText('Rebase'));
    expect(onConfirm).toHaveBeenCalledWith({ localChanges: 'stash' });
  });
});

// Discarding local changes can't be undone, so with discard preselected (the
// checkout.dirty setting) the button is a danger one that Enter doesn't press.
describe('DirtyActionModal — Enter does not discard', () => {
  it('starts on discard as set, unfocused and as a danger button, and Enter on the dialog does nothing', async () => {
    defaultsStore.set({ checkout: { dirty: 'discard' } } as never);
    const onConfirm = vi.fn();
    const { container } = render(DirtyActionModal, {
      title: 'Interactive Rebase', confirmLabel: 'Rebase', onConfirm, onClose: vi.fn(),
    });
    await tick();
    expect(container.querySelector<HTMLInputElement>('input[value="discard"]')!.checked).toBe(true);
    expect(container.querySelector('button.primary')).toBeNull();
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(document.activeElement).toBe(dialog);
    await fireEvent.keyDown(dialog, { key: 'Enter' });
    expect(onConfirm).not.toHaveBeenCalled();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onConfirm).toHaveBeenCalledWith({ localChanges: 'discard' });
  });
});
