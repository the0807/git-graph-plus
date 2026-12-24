import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import CreateBranchModal from '../CreateBranchModal.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';
import type { BranchData, BranchInfo, TagInfo } from '../../../lib/types';

function setBranches(branches: BranchInfo[] = [], tags: TagInfo[] = []) {
  const data: BranchData = { head: { detached: false, hash: '' }, branches, tags, remotes: [], stashes: [], worktrees: [] };
  branchStore.setData(data);
}

function makeBranch(name: string): BranchInfo {
  return { name, current: false, hash: 'abc123', ahead: 0, behind: 0 };
}

beforeEach(() => {
  setBranches();
});

describe('CreateBranchModal — defaults store', () => {
  it('initializes checkout and publish from defaultsStore.current.createBranch', async () => {
    defaultsStore.current.createBranch = { checkout: false, publish: true };
    const { container } = render(CreateBranchModal, {
      startPoint: 'main',
      onClose: vi.fn(),
      onCreate: vi.fn(),
    });
    const checkboxes = container.querySelectorAll<HTMLInputElement>('.modal-checkbox input[type="checkbox"]');
    expect(checkboxes[0]!.checked).toBe(false);  // checkout
    expect(checkboxes[1]!.checked).toBe(true);   // publish
  });
});

describe('CreateBranchModal', () => {
  it('creates only once a name is entered, trimmed, on click or Enter', async () => {
    const onCreate = vi.fn();
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate });
    const nameInput = container.querySelector<HTMLInputElement>('#create-branch-name')!;
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(submit.disabled).toBe(true);
    await fireEvent.keyDown(nameInput, { key: 'Enter' });
    expect(onCreate).not.toHaveBeenCalled();

    await fireEvent.input(nameInput, { target: { value: '  feature/x  ' } });
    expect(submit.disabled).toBe(false);
    await fireEvent.click(submit);
    await fireEvent.keyDown(nameInput, { key: 'Enter' });
    expect(onCreate.mock.calls).toEqual([['feature/x', 'main', true, false, undefined], ['feature/x', 'main', true, false, undefined]]);
  });

  it('asks where to publish when there are several remotes, starting on the one git pushes to', async () => {
    branchStore.setData({
      head: { detached: false, hash: '' }, tags: [], stashes: [], worktrees: [],
      branches: [{ ...makeBranch('main'), current: true, pushRemote: 'company' }],
      remotes: ['company', 'fork', 'origin'].map(name => ({ name, fetchUrl: '', pushUrl: '' })),
    });
    defaultsStore.current.createBranch = { checkout: true, publish: false };
    const onCreate = vi.fn();
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate });
    await fireEvent.input(container.querySelector('#create-branch-name')!, { target: { value: 'x' } });
    const submit = () => fireEvent.click(container.querySelector('button.primary')!);
    // Above the checkboxes, as in the other modals, and off until it is to be published.
    const select = container.querySelector<HTMLButtonElement>('.color-select-btn')!;
    expect(select.compareDocumentPosition(container.querySelector('.modal-checkbox')!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(select.disabled).toBe(true);
    await submit();
    expect(onCreate).toHaveBeenLastCalledWith('x', 'main', true, false, undefined);

    await fireEvent.click(container.querySelectorAll('.modal-checkbox input')[1]!);
    expect(select.disabled).toBe(false);
    await submit();
    expect(onCreate).toHaveBeenLastCalledWith('x', 'main', true, true, 'company');
    await fireEvent.click(container.querySelector('.color-select-btn')!);
    await fireEvent.click([...container.querySelectorAll('.color-select-option')].find(o => o.textContent?.includes('fork'))!);
    await submit();
    expect(onCreate).toHaveBeenLastCalledWith('x', 'main', true, true, 'fork');
  });

  it('refuses a name a branch or tag already has, or that git would reject', async () => {
    setBranches([makeBranch('feature/login')], [{ name: 'v1.0', hash: 'abc', isAnnotated: false }]);
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate: vi.fn() });
    for (const name of ['feature/login', 'v1.0', 'bad^name']) {
      await fireEvent.input(container.querySelector<HTMLInputElement>('#create-branch-name')!, { target: { value: name } });
      expect(container.querySelector('.modal-warning'), name).not.toBeNull();
      expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled, name).toBe(true);
    }
  });

  it('falls back to HEAD when start point is blanked out', async () => {
    const onCreate = vi.fn();
    const { container } = render(CreateBranchModal, {
      startPoint: '',
      onClose: vi.fn(),
      onCreate,
    });
    const nameInput = container.querySelector<HTMLInputElement>('#create-branch-name');
    await fireEvent.input(nameInput!, { target: { value: 'wip' } });

    const submit = container.querySelector<HTMLButtonElement>('button.primary');
    await fireEvent.click(submit!);

    expect(onCreate).toHaveBeenCalledWith('wip', 'HEAD', true, false, undefined);
  });

  it('passes the checkout and publish choices', async () => {
    const onCreate = vi.fn();
    const { container } = render(CreateBranchModal, { startPoint: 'main', onClose: vi.fn(), onCreate });
    await fireEvent.input(container.querySelector<HTMLInputElement>('#create-branch-name')!, { target: { value: 'feature/x' } });
    const [checkout, publish] = container.querySelectorAll<HTMLInputElement>('.modal-checkbox input[type="checkbox"]');
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    await fireEvent.click(checkout);
    await fireEvent.click(submit);
    await fireEvent.click(checkout);
    await fireEvent.click(publish);
    await fireEvent.click(submit);
    expect(onCreate.mock.calls).toEqual([['feature/x', 'main', false, false, undefined], ['feature/x', 'main', true, true, undefined]]);
  });
});
