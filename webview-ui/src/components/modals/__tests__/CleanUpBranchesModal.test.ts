import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { BranchCleanup } from '../../../../../src/git/types';
import { replyToLatest } from '../../../__tests__/host-reply';
import { dateFormatStore } from '../../../lib/stores/date-format.svelte';
import CleanUpBranchesModal from '../CleanUpBranchesModal.svelte';

const by = { subject: 'Fix login', author: 'Ann', authorEmail: 'ann@example.com', authorDate: '2024-01-01T00:00:00Z', committerDate: '2024-02-02T00:00:00Z' };
const cleanup: BranchCleanup = {
  base: 'main',
  merged: [{ name: 'a', hash: '1', ...by, atBase: false }, { name: 'b', hash: '2', ...by, atBase: false }],
  gone: [{ name: 'squashed', hash: '3', ...by, unmerged: 2 }],
};

async function mount(answer: BranchCleanup | null) {
  const onClose = vi.fn();
  const onDelete = vi.fn();
  const { container } = render(CleanUpBranchesModal, { onClose, onDelete });
  const button = () => container.querySelector<HTMLButtonElement>('.danger-btn')!;
  expect(container.querySelector('.danger-btn')).toBeNull();
  replyToLatest('getBranchCleanup', 'branchCleanupData', { cleanup: answer });
  await Promise.resolve();
  await tick();
  const box = (label: string) => [...container.querySelectorAll('label')].find(l => l.querySelector('.clean-up-name, .clean-up-label')?.textContent?.startsWith(label))!.querySelector('input')!;
  return { container, onClose, onDelete, button, box };
}

describe('CleanUpBranchesModal', () => {
  it('picks the merged branches to begin with, and warns only for commits that would go', async () => {
    const { container, onDelete, button, box } = await mount(cleanup);
    expect([box('a').checked, box('b').checked, box('squashed').checked]).toEqual([true, true, false]);
    expect(container.querySelector('.modal-warning')).toBeNull();
    expect(container.querySelector('.clean-up-commit')?.textContent).toContain('Fix login');
    await fireEvent.click(box('squashed'));
    expect(container.querySelector('.modal-warning')).not.toBeNull();
    await fireEvent.click(button());
    expect(onDelete).toHaveBeenCalledWith([{ name: 'a', hash: '1' }, { name: 'b', hash: '2' }, { name: 'squashed', hash: '3' }]);
  });

  it('shows the date the user picked', async () => {
    dateFormatStore.set({ type: 'absolute', pattern: 'YYYY-MM', locale: 'en', source: 'author' });
    const { container } = await mount(cleanup);
    const date = () => container.querySelector('.commit-meta-date')?.textContent;
    expect(date()).toBe('2024-01');
    dateFormatStore.set({ type: 'absolute', pattern: 'YYYY-MM', locale: 'en', source: 'committer' });
    await tick();
    expect(date()).toBe('2024-02');
  });

  it('leaves a branch that may be new for the user to pick', async () => {
    const { button, box } = await mount({ ...cleanup, merged: [cleanup.merged[0], { ...cleanup.merged[1], atBase: true }] });
    expect([box('a').checked, box('b').checked]).toEqual([true, false]);
    expect(button().textContent).toBe('Delete (1)');
  });

  it('picks and leaves out a whole group at once', async () => {
    const { container, button, box } = await mount(cleanup);
    await fireEvent.click(box('Merged into'));
    expect(button().disabled).toBe(true);
    await fireEvent.click(box('Merged into'));
    expect(button().textContent).toBe('Delete (2)');
    expect(container.querySelector('.modal-status.is-success')?.textContent).toContain('No commits are lost');
    await fireEvent.click(box('a'));
    expect([box('Merged into').checked, box('Merged into').indeterminate]).toEqual([false, true]);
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
