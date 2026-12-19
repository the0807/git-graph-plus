import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
// Modal expects a Snippet child; CreateBranchModal renders Modal internally
// so reuse it as the harness — keeps us testing the real wiring without a
// per-test wrapper component.
import CreateBranchModal from '../CreateBranchModal.svelte';
import CreateTagModal from '../CreateTagModal.svelte';
import ResetModal from '../ResetModal.svelte';

describe('Modal (close behavior, exercised via CreateBranchModal)', () => {
  it('Escape key triggers onClose', async () => {
    const onClose = vi.fn();
    render(CreateBranchModal, { startPoint: 'main', onClose, onCreate: vi.fn() });
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape only fires onClose once even if the user mashes the key', async () => {
    const onClose = vi.fn();
    render(CreateBranchModal, { startPoint: 'main', onClose, onCreate: vi.fn() });
    await fireEvent.keyDown(window, { key: 'Escape' });
    await fireEvent.keyDown(window, { key: 'Escape' });
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('clicking the dedicated close button triggers onClose', async () => {
    const onClose = vi.fn();
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose, onCreate: vi.fn() });
    const closeBtn = container.querySelector<HTMLButtonElement>('.modal-close');
    await fireEvent.click(closeBtn!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('clicks inside the dialog do NOT bubble to the overlay close handler', async () => {
    const onClose = vi.fn();
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose, onCreate: vi.fn() });
    const dialog = container.querySelector<HTMLDivElement>('.modal');
    await fireEvent.click(dialog!);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders the title from the i18n key', () => {
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate: vi.fn() });
    const title = container.querySelector('.modal-title');
    expect(title?.textContent?.trim().length).toBeGreaterThan(0);
  });

  it('clicking the overlay (outside the dialog) triggers onClose after rAF', async () => {
    const onClose = vi.fn();
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose, onCreate: vi.fn() });
    // ready flag is set on the next animation frame
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const overlay = container.querySelector<HTMLDivElement>('.modal-overlay')!;
    await fireEvent.click(overlay);
    expect(onClose).toHaveBeenCalled();
  });

  it('stays open when a text selection is dragged from the dialog onto the overlay', async () => {
    const onClose = vi.fn();
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose, onCreate: vi.fn() });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const overlay = container.querySelector<HTMLDivElement>('.modal-overlay')!;
    await fireEvent.mouseDown(container.querySelector('input.modal-input')!);
    await fireEvent.mouseUp(overlay);
    await fireEvent.click(overlay);
    expect(onClose).not.toHaveBeenCalled();

    // A press that starts and ends on the overlay still closes it.
    await fireEvent.mouseDown(overlay);
    await fireEvent.mouseUp(overlay);
    await fireEvent.click(overlay);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Enter on the dialog clicks the first non-disabled .primary button', async () => {
    const onCreate = vi.fn();
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate });
    // Fill the input so primary becomes enabled
    const input = container.querySelector<HTMLInputElement>('input.modal-input')!;
    await fireEvent.input(input, { target: { value: 'new-branch' } });
    // Move focus to the dialog wrapper so handleDialogKeydown picks it up
    const dialog = container.querySelector<HTMLDivElement>('.modal')!;
    await fireEvent.keyDown(dialog, { key: 'Enter' });
    expect(onCreate).toHaveBeenCalled();
  });

  it('leaves Enter in a field to the field instead of clicking the primary button', async () => {
    // CreateTag's message box has no Enter handling of its own, so only the
    // Modal-level handler could submit from it: a newline must not create the tag.
    const onCreate = vi.fn();
    const { container } = render(CreateTagModal, { startPoint: 'main', onClose: vi.fn(), onCreate });
    await fireEvent.input(container.querySelector<HTMLInputElement>('#create-tag-name')!, { target: { value: 'v1' } });
    const message = container.querySelector<HTMLTextAreaElement>('#create-tag-message')!;
    await fireEvent.keyDown(message, { key: 'Enter' });
    expect(onCreate).not.toHaveBeenCalled();
    // The same key on the dialog itself does submit.
    await fireEvent.keyDown(container.querySelector<HTMLDivElement>('.modal')!, { key: 'Enter' });
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('non-Enter keydown on the dialog does nothing', async () => {
    const onCreate = vi.fn();
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate });
    const dialog = container.querySelector<HTMLDivElement>('.modal')!;
    await fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('exposes the dialog role, aria-modal and its title as the accessible name', () => {
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate: vi.fn() });
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.classList.contains('modal')).toBe(true);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = container.querySelector('.modal-title')!;
    expect(dialog.getAttribute('aria-labelledby')).toBe(title.id);
    expect(title.id).not.toBe('');
  });

  it('Tab from the last control wraps to the first, Shift+Tab from the first to the last', async () => {
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate: vi.fn() });
    const dialog = container.querySelector<HTMLElement>('.modal')!;
    const items = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    const first = items[0];
    const last = items[items.length - 1];

    last.focus();
    await fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    await fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('Tab while the dialog itself has focus moves into its first control', async () => {
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate: vi.fn() });
    const dialog = container.querySelector<HTMLElement>('.modal')!;
    dialog.focus();
    await fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(container.querySelector('.modal-close'));
  });

  it('returns focus to the element that opened it', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate: vi.fn() });
    expect(document.activeElement).not.toBe(opener);
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('an Esc already handled inside the dialog does not close it', async () => {
    const onClose = vi.fn();
    render(CreateBranchModal, { startPoint: 'main', onClose, onCreate: vi.fn() });
    const e = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    e.preventDefault();
    window.dispatchEvent(e);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Esc with a dropdown open closes the dropdown, not the modal; the next Esc closes the modal', async () => {
    const onClose = vi.fn();
    const { container } = render(ResetModal, { hash: 'abc1234', onConfirm: vi.fn(), onClose });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    expect(container.querySelector('.color-select-dropdown')).not.toBeNull();

    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(container.querySelector('.color-select-dropdown')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(container.querySelector('.color-select-btn'));

    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
