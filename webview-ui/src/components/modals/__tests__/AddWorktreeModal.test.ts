import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import AddWorktreeModal from '../AddWorktreeModal.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import type { BranchInfo, WorktreeInfo } from '../../../lib/types';
import { postFromHost } from '../../../__tests__/host-reply';

function setBranches(branches: BranchInfo[], worktrees: WorktreeInfo[] = []) {
  branchStore.setData({ head: { detached: false, hash: '' }, branches, tags: [], remotes: [], stashes: [], worktrees });
}

beforeEach(() => {
  setBranches([
    { name: 'main', current: true, hash: 'abc', ahead: 0, behind: 0 },
    { name: 'develop', current: false, hash: 'def', ahead: 0, behind: 0 },
  ]);
});

describe('AddWorktreeModal', () => {
  it('submit disabled until both branch name and location are filled', async () => {
    const { container } = render(AddWorktreeModal, {
      defaultPath: '',
      onClose: vi.fn(),
      onAdd: vi.fn(),
    });
    const newBranchCard = container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!;
    await fireEvent.click(newBranchCard);
    await tick();
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(submit.disabled).toBe(true);

    const branchInput = container.querySelector<HTMLInputElement>('#wt-branch')!;
    const locationInput = container.querySelector<HTMLInputElement>('#wt-location')!;
    await fireEvent.input(branchInput, { target: { value: 'feature-x' } });
    await fireEvent.input(locationInput, { target: { value: '/tmp/wt' } });
    await tick();
    expect(submit.disabled).toBe(false);
  });

  it('names the worktree only once its branch or its location is given', async () => {
    const { container } = render(AddWorktreeModal, { defaultPath: '/Users/me/worktrees/', onClose: vi.fn(), onAdd: vi.fn() });
    await fireEvent.click(container.querySelector('.choice-card[data-value="new"]')!);
    const pills = () => [...container.querySelectorAll('.modal-pill')].map(p => p.textContent);
    await tick();
    expect(pills()).toEqual(['New branch', 'New worktree']);
    await fireEvent.input(container.querySelector('#wt-branch')!, { target: { value: 'feature/x' } });
    expect(pills()).toEqual(['feature/x', 'feature-x']);
  });

  it('auto-fills location as a child folder under defaultPath (slashes replaced with dashes)', async () => {
    const { container } = render(AddWorktreeModal, {
      defaultPath: '/Users/me/worktrees/',
      onClose: vi.fn(),
      onAdd: vi.fn(),
    });
    const newBranchCard = container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!;
    await fireEvent.click(newBranchCard);
    await tick();
    const branchInput = container.querySelector<HTMLInputElement>('#wt-branch')!;
    const locationInput = container.querySelector<HTMLInputElement>('#wt-location')!;
    await fireEvent.input(branchInput, { target: { value: 'feature/login' } });
    await tick();
    expect(locationInput.value).toBe('/Users/me/worktrees/feature-login');
  });

  it('inserts a path separator when defaultPath has no trailing slash', async () => {
    const { container } = render(AddWorktreeModal, {
      defaultPath: '/Users/me/project.worktrees',
      onClose: vi.fn(),
      onAdd: vi.fn(),
    });
    const newBranchCard = container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!;
    await fireEvent.click(newBranchCard);
    await tick();
    const branchInput = container.querySelector<HTMLInputElement>('#wt-branch')!;
    const locationInput = container.querySelector<HTMLInputElement>('#wt-location')!;
    await fireEvent.input(branchInput, { target: { value: 'test' } });
    await tick();
    expect(locationInput.value).toBe('/Users/me/project.worktrees/test');
  });

  it('keeps location at defaultPath when branch name is cleared', async () => {
    const { container } = render(AddWorktreeModal, {
      defaultPath: '/Users/me/wt/',
      onClose: vi.fn(),
      onAdd: vi.fn(),
    });
    const newBranchCard = container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!;
    await fireEvent.click(newBranchCard);
    await tick();
    const branchInput = container.querySelector<HTMLInputElement>('#wt-branch')!;
    const locationInput = container.querySelector<HTMLInputElement>('#wt-location')!;
    await fireEvent.input(branchInput, { target: { value: 'feat' } });
    await tick();
    expect(locationInput.value).toBe('/Users/me/wt/feat');

    await fireEvent.input(branchInput, { target: { value: '' } });
    await tick();
    expect(locationInput.value).toBe('/Users/me/wt/');
  });

  it('does NOT auto-overwrite location when defaultPath is empty (user-controlled mode)', async () => {
    const { container } = render(AddWorktreeModal, {
      defaultPath: '',
      onClose: vi.fn(),
      onAdd: vi.fn(),
    });
    const newBranchCard = container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!;
    await fireEvent.click(newBranchCard);
    await tick();
    const branchInput = container.querySelector<HTMLInputElement>('#wt-branch')!;
    const locationInput = container.querySelector<HTMLInputElement>('#wt-location')!;
    await fireEvent.input(locationInput, { target: { value: '/my/custom/path' } });
    await fireEvent.input(branchInput, { target: { value: 'feature' } });
    await tick();
    // Location remains the user-typed value — no auto-overwrite.
    expect(locationInput.value).toBe('/my/custom/path');
  });

  it('Enter on the branch input submits when ready', async () => {
    const onAdd = vi.fn();
    const { container } = render(AddWorktreeModal, {
      defaultPath: '/wt/',
      onClose: vi.fn(),
      onAdd,
    });
    const newBranchCard = container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!;
    await fireEvent.click(newBranchCard);
    await tick();
    const branchInput = container.querySelector<HTMLInputElement>('#wt-branch')!;
    await fireEvent.input(branchInput, { target: { value: 'feat' } });
    await tick();
    await fireEvent.keyDown(branchInput, { key: 'Enter' });
    expect(onAdd).toHaveBeenCalled();
  });

  it('switching startAt branch via the dropdown propagates to onAdd', async () => {
    const onAdd = vi.fn();
    const { container } = render(AddWorktreeModal, {
      defaultPath: '/wt/',
      onClose: vi.fn(),
      onAdd,
    });
    const newBranchCard = container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!;
    await fireEvent.click(newBranchCard);
    await tick();
    // Open the startAt ColorSelect and pick "develop"
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const opts = container.querySelectorAll<HTMLButtonElement>('.color-select-option');
    const develop = Array.from(opts).find(o => o.textContent?.includes('develop'))!;
    await fireEvent.click(develop);
    const branchInput = container.querySelector<HTMLInputElement>('#wt-branch')!;
    await fireEvent.input(branchInput, { target: { value: 'feat' } });
    await tick();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onAdd).toHaveBeenCalledWith('/wt/feat', 'develop', 'feat');
  });

  it('rejects an invalid branch name and shows the warning', async () => {
    const { container } = render(AddWorktreeModal, {
      defaultPath: '/wt/',
      onClose: vi.fn(),
      onAdd: vi.fn(),
    });
    const newBranchCard = container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!;
    await fireEvent.click(newBranchCard);
    await tick();
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    const branchInput = container.querySelector<HTMLInputElement>('#wt-branch')!;
    // Leading dash would otherwise reach git as an option-style positional arg.
    await fireEvent.input(branchInput, { target: { value: '-evil' } });
    await tick();
    expect(submit.disabled).toBe(true);
    expect(container.querySelector('.modal-warning')).not.toBeNull();

    await fireEvent.input(branchInput, { target: { value: 'foo..bar' } });
    await tick();
    expect(submit.disabled).toBe(true);

    await fireEvent.input(branchInput, { target: { value: 'ok-name' } });
    await tick();
    expect(submit.disabled).toBe(false);
    expect(container.querySelector('.modal-warning')).toBeNull();
  });

  it('submit forwards (location, startAt, branchName) trimmed', async () => {
    const onAdd = vi.fn();
    const { container } = render(AddWorktreeModal, {
      defaultPath: '',
      onClose: vi.fn(),
      onAdd,
    });
    const newBranchCard = container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!;
    await fireEvent.click(newBranchCard);
    await tick();
    const branchInput = container.querySelector<HTMLInputElement>('#wt-branch')!;
    const locationInput = container.querySelector<HTMLInputElement>('#wt-location')!;
    await fireEvent.input(branchInput, { target: { value: '  feature/x  ' } });
    await fireEvent.input(locationInput, { target: { value: '  /tmp/wt  ' } });
    await tick();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);

    // startAt defaults to currentBranch.name = 'main'.
    expect(onAdd).toHaveBeenCalledWith('/tmp/wt', 'main', 'feature/x');
  });

  it('refuses a new branch name that already exists', async () => {
    const { container } = render(AddWorktreeModal, { defaultPath: '/tmp/wt', onClose: vi.fn(), onAdd: vi.fn() });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!);
    await tick();
    await fireEvent.input(container.querySelector<HTMLInputElement>('#wt-branch')!, { target: { value: 'develop' } });
    await tick();
    expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled).toBe(true);
    expect(container.querySelector('.modal-warning')?.textContent).toContain("'develop' already exists");
  });

  it('defaults to the first existing branch not already checked out in a worktree', async () => {
    const onAdd = vi.fn();
    setBranches([
      { name: 'main', current: true, hash: 'abc', ahead: 0, behind: 0 },
      { name: 'develop', current: false, hash: 'def', ahead: 0, behind: 0 },
    ], [
      { path: '/repo', hash: 'abc', branch: 'main', detached: false, locked: false, prunable: false, isMain: true },
    ]);

    const { container } = render(AddWorktreeModal, {
      defaultPath: '/wt/',
      onClose: vi.fn(),
      onAdd,
    });
    await tick();
    await tick();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);

    expect(onAdd).toHaveBeenCalledWith('/wt/develop', 'develop');
  });

  it('filters branches that are already checked out in worktrees from existing branch mode', async () => {
    const onAdd = vi.fn();
    setBranches([
      { name: 'main', current: true, hash: 'abc', ahead: 0, behind: 0 },
      { name: 'develop', current: false, hash: 'def', ahead: 0, behind: 0 },
      { name: 'feature/free', current: false, hash: 'fed', ahead: 0, behind: 0 },
    ], [
      { path: '/repo', hash: 'abc', branch: 'main', detached: false, locked: false, prunable: false, isMain: true },
      { path: '/repo-wt-develop', hash: 'def', branch: 'develop', detached: false, locked: false, prunable: false, isMain: false },
    ]);

    const { container } = render(AddWorktreeModal, {
      defaultPath: '/wt/',
      onClose: vi.fn(),
      onAdd,
    });
    await tick();
    await tick();

    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const options = Array.from(container.querySelectorAll<HTMLButtonElement>('.color-select-option'))
      .map(o => o.textContent ?? '');
    expect(options.some(text => text.includes('main'))).toBe(false);
    expect(options.some(text => text.includes('develop'))).toBe(false);
    expect(options.some(text => text.includes('feature/free'))).toBe(true);

    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onAdd).toHaveBeenCalledWith('/wt/feature-free', 'feature/free');
  });
});

describe('AddWorktreeModal — opened on a ref', () => {
  // main is checked out in the main worktree, develop in none.
  beforeEach(() => {
    setBranches([
      { name: 'main', current: true, hash: 'abc', ahead: 0, behind: 0 },
      { name: 'develop', current: false, hash: 'def', ahead: 0, behind: 0 },
    ], [{ path: '/repo', hash: 'abc', branch: 'main', detached: false, locked: false, prunable: false, isMain: true }]);
  });

  it('puts a branch no worktree has into the new worktree', async () => {
    const onAdd = vi.fn();
    const { container } = render(AddWorktreeModal, { defaultPath: '/wt/', startPoint: 'develop', onClose: vi.fn(), onAdd });
    await tick();
    expect(container.querySelector('.choice-card[data-value="existing"]')!.getAttribute('aria-checked') === 'true').toBe(true);
    expect(container.querySelector('.modal-pill--target')!.textContent).toContain('develop');
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onAdd).toHaveBeenCalledWith('/wt/develop', 'develop');
  });

  it('starts a new branch from a branch already checked out', async () => {
    const onAdd = vi.fn();
    const { container } = render(AddWorktreeModal, { defaultPath: '/wt/', startPoint: 'main', onClose: vi.fn(), onAdd });
    await tick();
    expect(container.querySelector('.choice-card[data-value="new"]')!.getAttribute('aria-checked') === 'true').toBe(true);
    await fireEvent.input(container.querySelector<HTMLInputElement>('#wt-branch')!, { target: { value: 'feat' } });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onAdd).toHaveBeenCalledWith('/wt/feat', 'main', 'feat');
  });

  it('starts from HEAD in a repo without branches', async () => {
    setBranches([]);
    const onAdd = vi.fn();
    const { container } = render(AddWorktreeModal, { defaultPath: '/wt', onClose: vi.fn(), onAdd });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.choice-card[data-value="new"]')!);
    await fireEvent.input(container.querySelector<HTMLInputElement>('#wt-branch')!, { target: { value: 'feat' } });
    await tick();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onAdd).toHaveBeenCalledWith('/wt/feat', 'HEAD', 'feat');
  });

  it('keeps a commit start point instead of swapping it for the first branch', async () => {
    const hash = 'a'.repeat(40);
    const onAdd = vi.fn();
    const { container } = render(AddWorktreeModal, { defaultPath: '/wt/', startPoint: hash, onClose: vi.fn(), onAdd });
    await tick();
    await fireEvent.input(container.querySelector<HTMLInputElement>('#wt-branch')!, { target: { value: 'feat' } });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onAdd).toHaveBeenCalledWith('/wt/feat', hash, 'feat');
  });

  it('stops rewriting a location the user typed', async () => {
    const onAdd = vi.fn();
    const { container } = render(AddWorktreeModal, { defaultPath: '/wt/', startPoint: 'main', onClose: vi.fn(), onAdd });
    await tick();
    const location = container.querySelector<HTMLInputElement>('#wt-location')!;
    await fireEvent.input(location, { target: { value: '/elsewhere/mine' } });
    await fireEvent.input(container.querySelector<HTMLInputElement>('#wt-branch')!, { target: { value: 'feat' } });
    await tick();
    expect(location.value).toBe('/elsewhere/mine');
    await fireEvent.keyDown(location, { key: 'Enter' });
    expect(onAdd).toHaveBeenCalledWith('/elsewhere/mine', 'main', 'feat');
  });
});

describe('AddWorktreeModal — Browse', () => {
  it('asks for a folder and puts the worktree in the picked one', async () => {
    globalThis.__postedMessages = [];
    const { container } = render(AddWorktreeModal, { defaultPath: '/repo.worktrees', onClose: vi.fn(), onAdd: vi.fn() });
    await tick();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.location-row button')!);
    const request = globalThis.__postedMessages.map(m => m.data as { type: string; payload: { requestId: string; defaultPath?: string } })
      .find(m => m.type === 'pickFolder')!;
    expect(request.payload.defaultPath).toBe('/repo.worktrees');

    postFromHost('folderPicked', { requestId: request.payload.requestId, path: '/elsewhere' });
    await tick();
    // Named after the chosen branch (the first one, main), as under the default folder.
    expect(container.querySelector<HTMLInputElement>('#wt-location')!.value).toBe('/elsewhere/main');
  });

  it('is not offered where the editor has no folder dialog', async () => {
    uiStore.canPickFolder = false;
    try {
      const { container } = render(AddWorktreeModal, { defaultPath: '/repo.worktrees', onClose: vi.fn(), onAdd: vi.fn() });
      await tick();
      expect(container.querySelector('.location-row button')).toBeNull();
    } finally {
      uiStore.canPickFolder = true;
    }
  });

  it('leaves the location alone when the dialog is cancelled', async () => {
    globalThis.__postedMessages = [];
    const { container } = render(AddWorktreeModal, { defaultPath: '/repo.worktrees', onClose: vi.fn(), onAdd: vi.fn() });
    await tick();
    const before = container.querySelector<HTMLInputElement>('#wt-location')!.value;
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.location-row button')!);
    const request = globalThis.__postedMessages.map(m => m.data as { type: string; payload: { requestId: string } }).find(m => m.type === 'pickFolder')!;
    postFromHost('folderPicked', { requestId: request.payload.requestId, path: null });
    await tick();
    expect(container.querySelector<HTMLInputElement>('#wt-location')!.value).toBe(before);
  });
});

describe('AddWorktreeModal — branch cards', () => {
  it('greys out "use existing" when every branch is already open, saying why', async () => {
    setBranches([{ name: 'main', current: true, hash: 'abc', ahead: 0, behind: 0 }],
      [{ path: '/repo', hash: 'abc', branch: 'main', detached: false, locked: false, prunable: false, isMain: true }]);
    const { container } = render(AddWorktreeModal, { defaultPath: '/wt/', onClose: vi.fn(), onAdd: vi.fn() });
    await tick();
    const existing = container.querySelector<HTMLButtonElement>('.choice-card[data-value="existing"]')!;
    expect(existing.disabled).toBe(true);
    expect(existing.textContent).toContain('Every branch is already open');
    expect(container.querySelector('.choice-card[data-value="new"]')!.getAttribute('aria-checked')).toBe('true');
  });
});
