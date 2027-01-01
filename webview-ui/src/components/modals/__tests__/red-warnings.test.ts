import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { replyToLatest, settle } from '../../../__tests__/host-reply';
import { tagClash } from '../../../__tests__/tag-clash-fixture';
import { branchStore } from '../../../lib/stores/branches.svelte';
import CleanUpBranchesModal from '../CleanUpBranchesModal.svelte';
import DeleteBranchModal from '../DeleteBranchModal.svelte';
import FetchModal from '../FetchModal.svelte';
import MergeBranchModal from '../MergeBranchModal.svelte';
import ResetModal from '../ResetModal.svelte';
import StashBranchModal from '../StashBranchModal.svelte';
import StashDropModal from '../StashDropModal.svelte';

// The part of a text that says what is lost is drawn in red, and a name in it
// can't add markup of its own.

const onClose = vi.fn();
const red = (container: HTMLElement) => [...container.querySelectorAll('.modal-emph--danger')].map(e => e.textContent);
const NAME = 'a<b>&c';

describe('what a modal says is lost is red', () => {
  beforeEach(() => { branchStore.worktrees = []; });
  afterEach(() => { branchStore.worktrees = []; });

  it('Stash drop', () => {
    const { container } = render(StashDropModal, { index: 0, message: 'WIP', onClose, onDrop: vi.fn() });
    expect(red(container)).toEqual(['cannot be undone']);
  });

  it('Branch from a stash', () => {
    const { container } = render(StashBranchModal, { index: 0, message: 'WIP', onClose, onCreate: vi.fn() });
    expect(red(container)).toEqual(['dropped']);
  });

  it('Delete branch with a linked worktree', () => {
    branchStore.worktrees = [{ path: '/wt', hash: 'h1', branch: NAME, detached: false, locked: false, prunable: false, isMain: false }];
    const { container } = render(DeleteBranchModal, { branchName: NAME, onClose, onDelete: vi.fn() });
    expect(red(container)).toEqual(['lost']);
    expect(container.querySelector('.modal-warning')!.textContent).toContain(`"${NAME}"`);
  });

  it('Reset that leaves commits behind', async () => {
    const { container } = render(ResetModal, { hash: 'abcdef1234567890', branchName: NAME, onClose, onConfirm: vi.fn() });
    replyToLatest('getResetImpact', 'resetImpact', { lost: 3, isAncestor: false });
    await settle();
    expect(red(container)).toEqual(['leave the branch']);
    expect(container.querySelector('.modal-warning')!.textContent).toContain(`'${NAME}'`);
  });

  it('Clean up of a branch with unmerged commits', async () => {
    const { container } = render(CleanUpBranchesModal, { onClose, onDelete: vi.fn() });
    const by = { subject: 's', author: 'Ann', authorEmail: 'ann@example.com', authorDate: '2024-01-01T00:00:00Z', committerDate: '2024-02-02T00:00:00Z' };
    replyToLatest('getBranchCleanup', 'branchCleanupData', { cleanup: { base: 'main', merged: [], gone: [{ name: 'squashed', hash: '3', ...by, unmerged: 2 }] } });
    await settle();
    await fireEvent.click(container.querySelector('.clean-up-row input')!);
    expect(red(container)).toEqual(['unmerged']);
  });

  it('Merge that deletes the source branch', async () => {
    const { container } = render(MergeBranchModal, { props: { source: 'x', target: 'main', canDeleteSource: true, onClose, onMerge: vi.fn() } });
    await fireEvent.click([...container.querySelectorAll('input[type="checkbox"]')].at(-1)!);
    expect(red(container)).toEqual(['deleted']);
  });

  it('but not the status line next to the buttons', async () => {
    const { container } = render(FetchModal, { remotes: [{ name: 'origin' }], initialRemote: 'origin', onClose, onFetch: vi.fn() });
    replyToLatest('getTagClashes', 'tagClashes', { clashes: [tagClash('v1', 'origin'), tagClash('v2', 'origin')] });
    await settle();
    await fireEvent.click(container.querySelector('input[type="checkbox"]')!);
    expect(red(container)).toEqual([]);
    expect(container.querySelector('.modal-status')!.textContent!.trim()).toBe('Overwrites 2 local tags');
  });
});
