import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import RenameBranchModal from '../RenameBranchModal.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';

describe('RenameBranchModal', () => {
  it('sends a changed name trimmed, on click or Enter; blank or the old name (even padded) sends nothing', async () => {
    const onRename = vi.fn();
    const { container } = render(RenameBranchModal, { oldName: 'feature/x', onClose: vi.fn(), onRename });
    const input = container.querySelector<HTMLInputElement>('#rename-branch-input')!;
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(submit.disabled).toBe(true);
    for (const same of [' feature/x ', '   ']) {
      await fireEvent.input(input, { target: { value: same } });
      expect(submit.disabled).toBe(true);
    }
    await fireEvent.input(input, { target: { value: '  feature/y ' } });
    expect(submit.disabled).toBe(false);
    await fireEvent.click(submit);
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRename.mock.calls).toEqual([['feature/y'], ['feature/y']]);
  });

  it('refuses the name of another branch or a tag, or one git would reject', async () => {
    branchStore.setData({
      head: { detached: false, hash: '' }, remotes: [], stashes: [], worktrees: [],
      branches: [{ name: 'feature/x', current: false, hash: 'a', ahead: 0, behind: 0 }, { name: 'dev', current: false, hash: 'b', ahead: 0, behind: 0 }],
      tags: [{ name: 'v1', hash: 'a' } as never],
    });
    const { container } = render(RenameBranchModal, { oldName: 'feature/x', onClose: vi.fn(), onRename: vi.fn() });
    const input = container.querySelector<HTMLInputElement>('input')!;
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    for (const name of ['dev', 'v1', 'bad:name']) {
      await fireEvent.input(input, { target: { value: name } });
      await tick();
      expect(submit.disabled).toBe(true);
      expect(container.querySelector('.modal-warning')).not.toBeNull();
    }
  });

  it('opens with the name selected, to type over', () => {
    const { container } = render(RenameBranchModal, { oldName: 'feature/x', onClose: vi.fn(), onRename: vi.fn() });
    const input = container.querySelector<HTMLInputElement>('#rename-branch-input')!;
    expect([document.activeElement, input.selectionStart, input.selectionEnd]).toEqual([input, 0, 9]);
  });
});
