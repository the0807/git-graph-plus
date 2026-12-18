import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import RenameBranchModal from '../RenameBranchModal.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';

beforeEach(() => { i18n.setLocale('en'); });

describe('RenameBranchModal', () => {
  it('starts with submit disabled (name === oldName)', () => {
    const { container } = render(RenameBranchModal, {
      oldName: 'feature/x',
      onClose: vi.fn(),
      onRename: vi.fn(),
    });
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(submit.disabled).toBe(true);
  });

  it('enables submit when the user changes the name to something valid', async () => {
    const { container } = render(RenameBranchModal, {
      oldName: 'feature/x',
      onClose: vi.fn(),
      onRename: vi.fn(),
    });
    const input = container.querySelector<HTMLInputElement>('#rename-branch-input')!;
    await fireEvent.input(input, { target: { value: 'feature/y' } });
    await tick();
    expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled).toBe(false);
  });

  it('sends the name trimmed, and treats the old name padded with spaces as unchanged', async () => {
    const onRename = vi.fn();
    const { container } = render(RenameBranchModal, { oldName: 'feature/x', onClose: vi.fn(), onRename });
    const input = container.querySelector<HTMLInputElement>('#rename-branch-input')!;
    const submit = () => container.querySelector<HTMLButtonElement>('button.primary')!;
    await fireEvent.input(input, { target: { value: ' feature/x ' } });
    await tick();
    expect(submit().disabled).toBe(true);
    await fireEvent.input(input, { target: { value: '  feature/y ' } });
    await tick();
    await fireEvent.click(submit());
    expect(onRename).toHaveBeenCalledWith('feature/y');
  });

  it('disables submit and shows warning when the name has invalid characters', async () => {
    const { container } = render(RenameBranchModal, {
      oldName: 'feature/x',
      onClose: vi.fn(),
      onRename: vi.fn(),
    });
    const input = container.querySelector<HTMLInputElement>('#rename-branch-input')!;
    await fireEvent.input(input, { target: { value: 'bad:name' } });
    await tick();
    expect(container.querySelector('.modal-warning')).not.toBeNull();
    expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled).toBe(true);
  });

  it('disables submit when the name is blanked out entirely', async () => {
    const { container } = render(RenameBranchModal, {
      oldName: 'feature/x',
      onClose: vi.fn(),
      onRename: vi.fn(),
    });
    const input = container.querySelector<HTMLInputElement>('#rename-branch-input')!;
    await fireEvent.input(input, { target: { value: '   ' } });
    await tick();
    expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled).toBe(true);
  });

  it('calls onRename with the new value on Enter', async () => {
    const onRename = vi.fn();
    const { container } = render(RenameBranchModal, {
      oldName: 'feature/x',
      onClose: vi.fn(),
      onRename,
    });
    const input = container.querySelector<HTMLInputElement>('#rename-branch-input')!;
    await fireEvent.input(input, { target: { value: 'feature/y' } });
    await tick();
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRename).toHaveBeenCalledWith('feature/y');
  });

  it('refuses the name of another branch or a tag', async () => {
    branchStore.setData({
      head: { detached: false, hash: '' }, remotes: [], stashes: [], worktrees: [],
      branches: [{ name: 'feature/x', current: false, hash: 'a', ahead: 0, behind: 0 }, { name: 'dev', current: false, hash: 'b', ahead: 0, behind: 0 }],
      tags: [{ name: 'v1', hash: 'a' } as never],
    });
    const { container } = render(RenameBranchModal, { oldName: 'feature/x', onClose: vi.fn(), onRename: vi.fn() });
    const input = container.querySelector<HTMLInputElement>('input')!;
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    for (const name of ['dev', 'v1']) {
      await fireEvent.input(input, { target: { value: name } });
      await tick();
      expect(submit.disabled).toBe(true);
      expect(container.querySelector('.modal-warning')).not.toBeNull();
    }
  });
});
