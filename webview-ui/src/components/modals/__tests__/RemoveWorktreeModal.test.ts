import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import RemoveWorktreeModal from '../RemoveWorktreeModal.svelte';
import { i18n, t } from '../../../lib/i18n/index.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';
import { expectEnterDoesNotRun } from '../../../__tests__/enter-guard';

const baseProps = {
  path: '/repo/wt-feat',
  branch: 'feat/x',
  onClose: vi.fn(),
  onRemove: vi.fn(),
};

beforeEach(() => { i18n.setLocale('en'); });

describe('RemoveWorktreeModal', () => {
  it('default remove passes deleteBranch=false', async () => {
    const onRemove = vi.fn();
    const { container } = render(RemoveWorktreeModal, { ...baseProps, onRemove });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onRemove).toHaveBeenCalledWith(false, false);
  });

  it('checking deleteBranch deletes it without force (-d) by default', async () => {
    const onRemove = vi.fn();
    const { container } = render(RemoveWorktreeModal, { ...baseProps, onRemove });
    await fireEvent.click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onRemove).toHaveBeenCalledWith(true, false);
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

  it('hides the deleteBranch checkbox when branch is empty (detached worktree)', () => {
    const { container } = render(RemoveWorktreeModal, { ...baseProps, branch: '' });
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('cancel fires onClose, not onRemove', async () => {
    const onClose = vi.fn();
    const onRemove = vi.fn();
    const { container } = render(RemoveWorktreeModal, { ...baseProps, onClose, onRemove });
    await fireEvent.click(container.querySelectorAll('button')[0]);
    expect(onClose).toHaveBeenCalled();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('shows no destructive-default banner when defaults are false', () => {
    const { container } = render(RemoveWorktreeModal, baseProps);
    const bannerText = t('removeWorktree.deleteBranchWarning').replace(/<[^>]*>/g, '');
    const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
    expect(alerts.every(el => !el.textContent?.includes(bannerText))).toBe(true);
  });

  it('initializes deleteBranch from store, checkbox checked and banner shown when deleteBranch default is true', () => {
    defaultsStore.current.removeWorktree = { deleteBranch: true, forceDeleteBranch: false };
    const { container } = render(RemoveWorktreeModal, baseProps);
    const box = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.checked).toBe(true);
    const bannerText = t('removeWorktree.deleteBranchWarning').replace(/<[^>]*>/g, '');
    const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
    expect(alerts.some(el => el.textContent?.includes(bannerText))).toBe(true);
  });

  it('ignores the deleteBranch default for a detached worktree (no branch)', async () => {
    defaultsStore.current.removeWorktree = { deleteBranch: true, forceDeleteBranch: false };
    const onRemove = vi.fn();
    const { container } = render(RemoveWorktreeModal, { ...baseProps, branch: '', onRemove });
    const bannerText = t('removeWorktree.deleteBranchWarning').replace(/<[^>]*>/g, '');
    const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
    expect(alerts.every(el => !el.textContent?.includes(bannerText))).toBe(true);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onRemove).toHaveBeenCalledWith(false, false);
  });
});

describe('RemoveWorktreeModal — Enter does not run it', () => {
  it('leaves the remove to a click', async () => {
    const action = vi.fn();
    const { container } = render(RemoveWorktreeModal, { ...baseProps, onRemove: action });
    await expectEnterDoesNotRun(container, action);
  });
});
