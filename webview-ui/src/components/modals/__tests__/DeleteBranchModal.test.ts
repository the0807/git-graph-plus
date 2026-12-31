import { describe, it, expect, vi } from 'vitest';
import { tick } from 'svelte';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import { makeCommit } from '../../../__tests__/commit-fixture';
import { replyToLatest } from '../../../__tests__/host-reply';
import DeleteBranchModal from '../DeleteBranchModal.svelte';
import { rangeRequests } from './commit-range.helpers';
import { t } from '../../../lib/i18n/index.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

const baseProps = {
  branchName: 'feature/x',
  onClose: vi.fn(),
  onDelete: vi.fn(),
};

describe('DeleteBranchModal — payload', () => {
  it('default delete passes force=false, no worktree path, deleteRemote=false', async () => {
    const onDelete = vi.fn();
    const { container } = render(DeleteBranchModal, { ...baseProps, onDelete });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onDelete).toHaveBeenCalledWith(false, undefined, false);
  });

  it('checking -D toggles force=true', async () => {
    const onDelete = vi.fn();
    const { container } = render(DeleteBranchModal, { ...baseProps, onDelete });
    const forceBox = container.querySelector<HTMLInputElement>('label.modal-checkbox input[type="checkbox"]')!;
    await fireEvent.click(forceBox);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onDelete.mock.calls[0][0]).toBe(true);
  });
});

describe('DeleteBranchModal — linked worktree warning', () => {
  it('shows warning + passes worktree path when branch is checked out in another worktree', async () => {
    branchStore.worktrees = [
      { path: '/main/repo', hash: 'h0', branch: 'main', detached: false, locked: false, prunable: false, isMain: true },
      { path: '/repo/wt-1', hash: 'h1', branch: 'feature/x', detached: false, locked: false, prunable: false, isMain: false },
    ];
    const onDelete = vi.fn();
    const { container } = render(DeleteBranchModal, { ...baseProps, onDelete });
    expect(container.querySelector('.modal-warning')).not.toBeNull();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onDelete).toHaveBeenCalledWith(false, '/repo/wt-1', false);
  });

  it('does not pass a worktree path when no non-main worktree has the branch', async () => {
    branchStore.worktrees = [
      { path: '/main/repo', hash: 'h0', branch: 'feature/x', detached: false, locked: false, prunable: false, isMain: true },
    ];
    const onDelete = vi.fn();
    const { container } = render(DeleteBranchModal, { ...baseProps, onDelete });
    expect(container.querySelector('.modal-warning')).toBeNull();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onDelete.mock.calls[0][1]).toBeUndefined();
  });
});

describe('DeleteBranchModal — defaults store', () => {
  it('initializes deleteRemote from store and shows banner when deleteRemote default is true', () => {
    // Set up store so deleteRemote option is visible
    branchStore.branches = [
      { name: 'feature/x', current: false, ahead: 0, behind: 0, hash: 'h', upstream: 'origin/feature/x' },
      { name: 'origin/feature/x', current: false, remote: 'origin', ahead: 0, behind: 0, hash: 'h' },
    ];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    defaultsStore.current.deleteBranch = { force: false, deleteRemote: true };
    const { container } = render(DeleteBranchModal, baseProps);
    const boxes = container.querySelectorAll<HTMLInputElement>('label.modal-checkbox input[type="checkbox"]');
    expect(boxes[1].checked).toBe(true); // deleteRemote checkbox is checked
    const bannerText = t('deleteBranch.deleteRemoteWarning').replace(/<[^>]*>/g, '');
    const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
    expect(alerts.some(el => el.textContent?.includes(bannerText))).toBe(true);
  });

  it('ignores the deleteRemote default when the branch has no remote (no warning, passes false)', async () => {
    defaultsStore.current.deleteBranch = { force: false, deleteRemote: true };
    const onDelete = vi.fn();
    const { container } = render(DeleteBranchModal, { ...baseProps, onDelete });
    const bannerText = t('deleteBranch.deleteRemoteWarning').replace(/<[^>]*>/g, '');
    const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
    expect(alerts.every(el => !el.textContent?.includes(bannerText))).toBe(true);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onDelete).toHaveBeenCalledWith(false, undefined, false);
  });
});

describe('DeleteBranchModal — remote-delete option', () => {
  it('detects an unconfigured remote via name fallback', () => {
    branchStore.branches = [
      { name: 'feature/x', current: false, ahead: 0, behind: 0, hash: 'h' },
      { name: 'origin/feature/x', current: false, remote: 'origin', ahead: 0, behind: 0, hash: 'h' },
    ];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    const { container } = render(DeleteBranchModal, baseProps);
    expect(container.querySelectorAll('label.modal-checkbox').length).toBe(2);
  });

  it('names the remote branch it deletes', () => {
    branchStore.branches = [
      { name: 'feature/x', current: false, ahead: 0, behind: 0, hash: 'h' },
      { name: 'origin/feature/x', current: false, remote: 'origin', ahead: 0, behind: 0, hash: 'h' },
    ];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    const { container } = render(DeleteBranchModal, baseProps);
    expect(container.textContent).toContain('Also delete remote branch (origin/feature/x)');
  });

  it('hides the "delete remote" checkbox when no matching remote branch exists', () => {
    branchStore.branches = [
      { name: 'feature/x', current: false, ahead: 0, behind: 0, hash: 'h' },
    ];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    const { container } = render(DeleteBranchModal, baseProps);
    expect(container.querySelectorAll('label.modal-checkbox').length).toBe(1);
  });

  it('checking the deleteRemote box propagates into payload', async () => {
    branchStore.branches = [
      { name: 'feature/x', current: false, ahead: 0, behind: 0, hash: 'h', upstream: 'origin/feature/x' },
      { name: 'origin/feature/x', current: false, remote: 'origin', ahead: 0, behind: 0, hash: 'h' },
    ];
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    const onDelete = vi.fn();
    const { container } = render(DeleteBranchModal, { ...baseProps, onDelete });
    const boxes = container.querySelectorAll<HTMLInputElement>('label.modal-checkbox input[type="checkbox"]');
    const warning = t('deleteBranch.deleteRemoteWarning').replace(/<[^>]*>/g, '');
    expect(container.textContent).not.toContain(warning);
    await fireEvent.click(boxes[1]); // deleteRemote
    expect(container.textContent).toContain(warning);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onDelete.mock.calls[0][2]).toBe(true);
  });
});

describe('DeleteBranchModal — commits only the branch has', () => {
  it('is wide only with a list of them', async () => {
    const wide = (el: Element) => el.querySelector('.modal')!.classList.contains('modal--wide');
    const { container } = render(DeleteBranchModal, baseProps);
    expect(wide(container)).toBe(false);
    replyToLatest('getCommitRange', 'commitRangeData', { commits: [], total: 0 });
    await tick();
    expect(wide(container)).toBe(false);
    const other = render(DeleteBranchModal, baseProps).container;
    replyToLatest('getCommitRange', 'commitRangeData', { commits: [makeCommit('c1')], total: 1 });
    await waitFor(() => expect(wide(other)).toBe(true));
  });

  it('counts the remote branch in only when it is deleted too', async () => {
    branchStore.branches = [
      { name: 'feature/x', current: false, hash: 'h1', upstream: 'fork/feature/x', ahead: 0, behind: 0 },
      { name: 'fork/feature/x', current: false, remote: 'fork', hash: 'h1', ahead: 0, behind: 0 },
    ];
    branchStore.remotes = [{ name: 'fork', fetchUrl: 'u', pushUrl: 'u' }];
    defaultsStore.current.deleteBranch = { force: false, deleteRemote: false };
    const { container } = render(DeleteBranchModal, baseProps);
    await fireEvent.click(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[1]);
    expect(rangeRequests()).toEqual([
      { kind: 'onlyOn', refs: ['refs/heads/feature/x'] },
      { kind: 'onlyOn', refs: ['refs/heads/feature/x', 'refs/remotes/fork/feature/x'] },
    ]);
  });
});
