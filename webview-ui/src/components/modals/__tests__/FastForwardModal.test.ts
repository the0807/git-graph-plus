import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import FastForwardModal from '../FastForwardModal.svelte';
import { rangeRequests } from './commit-range.helpers';

const baseProps = {
  localBranch: 'main',
  remote: 'origin/main',
  isCurrentBranch: true,
  onClose: vi.fn(),
  onConfirm: vi.fn(),
};

describe('FastForwardModal', () => {
  it('confirm button fires onConfirm', async () => {
    const onConfirm = vi.fn();
    const { container } = render(FastForwardModal, { ...baseProps, onConfirm });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onConfirm).toHaveBeenCalled();
  });

  it('renders both local and remote pills', () => {
    const { container } = render(FastForwardModal, baseProps);
    const text = container.textContent ?? '';
    expect(text).toContain('main');
    expect(text).toContain('origin/main');
  });

  it('speaks of a checkout only when the branch is not the current one', () => {
    const shown = (isCurrentBranch: boolean) => {
      const { container } = render(FastForwardModal, { ...baseProps, isCurrentBranch, checkout: true });
      return [container.querySelector('button.primary')!.textContent, container.querySelector('.modal-desc')!.textContent];
    };
    expect(shown(true)).toEqual(['Fast-forward', 'Fast-forward the current branch to match the remote.']);
    expect(shown(false)).toEqual(['Checkout and Fast-forward', 'Checkout local branch and fast-forward it to remote branch.']);
  });

  it('current branch: no "without checkout" checkbox, confirms with checkout', async () => {
    const onConfirm = vi.fn();
    const { container } = render(FastForwardModal, { ...baseProps, isCurrentBranch: true, onConfirm });
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onConfirm).toHaveBeenCalledWith(false);
  });

  it('non-current branch: defaults to no-checkout and confirms with it', async () => {
    const onConfirm = vi.fn();
    const { container } = render(FastForwardModal, { ...baseProps, isCurrentBranch: false, onConfirm });
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox).not.toBeNull();
    expect(checkbox!.checked).toBe(true);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onConfirm).toHaveBeenCalledWith(true);
  });

  it('a branch of another worktree: shows its folder, and offers no checkout, which git would refuse', async () => {
    const onConfirm = vi.fn();
    const worktree = { ref: 'main', path: '/repo', displayPath: '/repo', isMain: true };
    const { container } = render(FastForwardModal, { ...baseProps, isCurrentBranch: false, checkout: true, worktree, onConfirm });
    expect(container.querySelector('.folder-path')?.textContent).toBe('/repo');
    expect(container.querySelector('.modal-pill--target .codicon-home')).not.toBeNull();
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onConfirm).toHaveBeenCalledWith(true);
  });

  it('non-current branch opened by a checkout: starts with checkout on', async () => {
    const onConfirm = vi.fn();
    const { container } = render(FastForwardModal, { ...baseProps, isCurrentBranch: false, checkout: true, onConfirm });
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onConfirm).toHaveBeenCalledWith(false);
  });
});

it('lists the commits the branch gets', () => {
  render(FastForwardModal, baseProps);
  expect(rangeRequests()).toEqual([{ kind: 'between', from: 'refs/heads/main', to: 'refs/remotes/origin/main' }]);
});
