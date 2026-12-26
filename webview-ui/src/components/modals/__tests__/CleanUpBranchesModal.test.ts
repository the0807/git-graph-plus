import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { BranchCleanup } from '../../../../../src/git/types';
import { replyToLatest } from '../../../__tests__/host-reply';
import CleanUpBranchesModal from '../CleanUpBranchesModal.svelte';

const cleanup: BranchCleanup = {
  base: 'main',
  merged: [{ name: 'a', hash: '1' }, { name: 'b', hash: '2' }],
  gone: [{ name: 'squashed', hash: '3', unmerged: 2 }],
};

async function mount(answer: BranchCleanup | null) {
  const onClose = vi.fn();
  const onDelete = vi.fn();
  const { container } = render(CleanUpBranchesModal, { onClose, onDelete });
  const button = () => container.querySelector<HTMLButtonElement>('.danger-btn')!;
  expect(button().disabled).toBe(true);
  replyToLatest('getBranchCleanup', 'branchCleanupData', { cleanup: answer });
  await Promise.resolve();
  await tick();
  const box = (label: string) => [...container.querySelectorAll('label')].find(l => l.textContent?.includes(label))!.querySelector('input')!;
  return { container, onClose, onDelete, button, box };
}

describe('CleanUpBranchesModal', () => {
  it('picks the merged branches to begin with, and warns only for commits that would go', async () => {
    const { container, onDelete, button, box } = await mount(cleanup);
    expect([box('a').checked, box('b').checked, box('squashed').checked]).toEqual([true, true, false]);
    expect(container.querySelector('.modal-warning')).toBeNull();
    await fireEvent.click(box('squashed'));
    expect(container.querySelector('.modal-warning')).not.toBeNull();
    await fireEvent.click(button());
    expect(onDelete).toHaveBeenCalledWith([{ name: 'a', hash: '1' }, { name: 'b', hash: '2' }, { name: 'squashed', hash: '3' }]);
  });

  it('picks and leaves out a whole group at once', async () => {
    const { button, box } = await mount(cleanup);
    await fireEvent.click(box('Merged into'));
    expect(button().disabled).toBe(true);
    await fireEvent.click(box('Merged into'));
    expect(button().textContent).toContain('(2)');
  });

  it('does not delete on Enter, and Cancel only closes', async () => {
    const { container, onClose, onDelete } = await mount(cleanup);
    await fireEvent.keyDown(container.querySelector('[role="dialog"]')!, { key: 'Enter' });
    await fireEvent.click(container.querySelector('.form-actions button')!);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('tells nothing to clean up from a failure', async () => {
    expect((await mount({ base: 'main', merged: [], gone: [] })).container.textContent).toContain('no branches to clean up');
    expect((await mount(null)).container.textContent).toContain("Couldn't read the branches");
  });
});
