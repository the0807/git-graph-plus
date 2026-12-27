import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import StashSaveModal from '../StashSaveModal.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

const baseProps = {
  onClose: vi.fn(),
  onSave: vi.fn(),
};

function findFlag(container: HTMLElement, flag: string): HTMLInputElement {
  const labels = container.querySelectorAll('label.modal-checkbox');
  for (const lbl of labels) {
    if (lbl.querySelector('.modal-flag-badge')?.textContent === flag) {
      return lbl.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    }
  }
  throw new Error(`flag ${flag} not found`);
}

describe('StashSaveModal', () => {
  it('Enter in the input submits the form', async () => {
    const onSave = vi.fn();
    const { container } = render(StashSaveModal, { ...baseProps, onSave });
    const input = container.querySelector<HTMLInputElement>('input.modal-input')!;
    await fireEvent.input(input, { target: { value: 'wip msg' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSave).toHaveBeenCalledWith('wip msg', true, false);
  });

  it('trims the message, so one of only spaces counts as none', async () => {
    const onSave = vi.fn();
    const { container } = render(StashSaveModal, { ...baseProps, onSave });
    const input = container.querySelector<HTMLInputElement>('input.modal-input')!;
    await fireEvent.input(input, { target: { value: '   ' } });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    await fireEvent.input(input, { target: { value: '  wip  ' } });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onSave.mock.calls.map(c => c[0])).toEqual(['', 'wip']);
  });

  it('includes untracked files and does not keep the index by default, and passes either flag toggled', async () => {
    const onSave = vi.fn();
    const { container } = render(StashSaveModal, { ...baseProps, onSave });
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    await fireEvent.click(submit);
    await fireEvent.click(findFlag(container, '--include-untracked'));
    await fireEvent.click(submit);
    await fireEvent.click(findFlag(container, '--include-untracked'));
    await fireEvent.click(findFlag(container, '--keep-index'));
    await fireEvent.click(submit);
    expect(onSave.mock.calls).toEqual([['', true, false], ['', false, false], ['', true, true]]);
  });

  it('initializes includeUntracked and keepIndex from defaultsStore', () => {
    defaultsStore.current.stashSave = { includeUntracked: false, keepIndex: true };
    const { container } = render(StashSaveModal, baseProps);
    const includeUntrackedCheckbox = findFlag(container, '--include-untracked');
    const keepIndexCheckbox = findFlag(container, '--keep-index');
    expect(includeUntrackedCheckbox.checked).toBe(false);
    expect(keepIndexCheckbox.checked).toBe(true);
  });

  it('opens with the focus in the message', () => {
    const { container } = render(StashSaveModal, baseProps);
    expect(document.activeElement).toBe(container.querySelector('input.modal-input'));
  });
});
