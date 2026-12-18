import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import StashBranchModal from '../StashBranchModal.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';

const baseProps = { index: 0, message: 'WIP debugging', onClose: vi.fn(), onCreate: vi.fn() };

beforeEach(() => {
  i18n.setLocale('en');
  branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'a1' }];
  branchStore.tags = [];
});

function nameInput(container: HTMLElement) {
  return container.querySelector<HTMLInputElement>('#stash-branch-name')!;
}
const createButton = (container: HTMLElement) => container.querySelector<HTMLButtonElement>('button.primary')!;

describe('StashBranchModal', () => {
  it('shows the stash it starts from', () => {
    const { container } = render(StashBranchModal, baseProps);
    expect(container.querySelector('.modal-pill--stash')?.textContent).toContain('WIP debugging');
  });

  it('shows stash@{n} for a stash without a message', () => {
    const { container } = render(StashBranchModal, { ...baseProps, index: 3, message: '' });
    expect(container.querySelector('.modal-pill--stash')?.textContent?.trim()).toBe('stash@{3}');
  });

  it('creates the branch with the trimmed name, on click or Enter', async () => {
    const onCreate = vi.fn();
    const { container } = render(StashBranchModal, { ...baseProps, onCreate });
    expect(createButton(container).disabled).toBe(true);
    await fireEvent.input(nameInput(container), { target: { value: '  from-stash ' } });
    await fireEvent.click(createButton(container));
    await fireEvent.keyDown(nameInput(container), { key: 'Enter' });
    expect(onCreate.mock.calls).toEqual([['from-stash'], ['from-stash']]);
  });

  it('refuses a name a branch already has, and says why', async () => {
    const onCreate = vi.fn();
    const { container } = render(StashBranchModal, { ...baseProps, onCreate });
    await fireEvent.input(nameInput(container), { target: { value: 'main' } });
    expect(container.textContent).toContain("A branch named 'main' already exists.");
    expect(createButton(container).disabled).toBe(true);
    await fireEvent.keyDown(nameInput(container), { key: 'Enter' });
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('cancel fires onClose', async () => {
    const onClose = vi.fn();
    const { container } = render(StashBranchModal, { ...baseProps, onClose });
    await fireEvent.click(Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'Cancel')!);
    expect(onClose).toHaveBeenCalled();
  });
});
