import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import RemoveWorktreeModal from '../RemoveWorktreeModal.svelte';
import { rangeRequests } from './commit-range.helpers';
import { t } from '../../../lib/i18n/index.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

const baseProps = {
  path: '/repo/wt-feat',
  branch: 'feat/x',
  onClose: vi.fn(),
  onRemove: vi.fn(),
};

describe('RemoveWorktreeModal', () => {
  it('keeps the branch by default; checking deleteBranch deletes it without force (-d)', async () => {
    const onRemove = vi.fn();
    const { container } = render(RemoveWorktreeModal, { ...baseProps, onRemove });
    const submit = container.querySelector<HTMLButtonElement>('button.danger-btn')!;
    const warning = t('removeWorktree.deleteBranchWarning').replace(/<[^>]*>/g, '');
    expect(container.textContent).not.toContain(warning);
    await fireEvent.click(submit);
    await fireEvent.click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    expect(container.textContent).toContain(warning);
    await fireEvent.click(submit);
    expect(onRemove.mock.calls).toEqual([[false, false], [true, false]]);
  });

  it('offers force delete (-D) only once the branch is to be deleted, with its warning', async () => {
    const onRemove = vi.fn();
    const { container } = render(RemoveWorktreeModal, { ...baseProps, onRemove });
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    await fireEvent.click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    const boxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(boxes).toHaveLength(2);
    expect(container.textContent).not.toContain('unmerged commits');
    await fireEvent.click(boxes[1]);
    expect(container.textContent).toContain('unmerged commits');
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onRemove).toHaveBeenCalledWith(true, true);
  });

  it('initializes deleteBranch from store, checkbox checked and banner shown when deleteBranch default is true', () => {
    defaultsStore.current.removeWorktree = { deleteBranch: true };
    const { container } = render(RemoveWorktreeModal, baseProps);
    const box = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.checked).toBe(true);
    const bannerText = t('removeWorktree.deleteBranchWarning').replace(/<[^>]*>/g, '');
    const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
    expect(alerts.some(el => el.textContent?.includes(bannerText))).toBe(true);
  });

  it('ignores the deleteBranch default for a detached worktree (no branch)', async () => {
    defaultsStore.current.removeWorktree = { deleteBranch: true };
    const onRemove = vi.fn();
    const { container } = render(RemoveWorktreeModal, { ...baseProps, branch: '', onRemove });
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    const bannerText = t('removeWorktree.deleteBranchWarning').replace(/<[^>]*>/g, '');
    const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
    expect(alerts.every(el => !el.textContent?.includes(bannerText))).toBe(true);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onRemove).toHaveBeenCalledWith(false, false);
  });
});

it('lists the commits only the branch has, once it is deleted too', async () => {
  defaultsStore.current.removeWorktree = { deleteBranch: false };
  const { container } = render(RemoveWorktreeModal, baseProps);
  expect(rangeRequests()).toEqual([]);
  await fireEvent.click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
  expect(rangeRequests()).toEqual([{ kind: 'onlyOn', refs: ['refs/heads/feat/x'] }]);
});
