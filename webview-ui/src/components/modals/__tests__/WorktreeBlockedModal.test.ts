import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import WorktreeBlockedModal from '../WorktreeBlockedModal.svelte';

const baseProps = {
  branches: [{ ref: 'feature/x', path: '/home/u/feature-x', displayPath: '~/feature-x', isMain: false }],
  onClose: vi.fn(),
  onCopyPath: vi.fn(),
  onReveal: vi.fn(),
  onOpenInNewWindow: vi.fn(),
};

describe('WorktreeBlockedModal', () => {
  it('primary button fires onOpenInNewWindow', async () => {
    const onOpenInNewWindow = vi.fn();
    const { container } = render(WorktreeBlockedModal, { ...baseProps, onOpenInNewWindow });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onOpenInNewWindow).toHaveBeenCalledWith('/home/u/feature-x');
  });

  it('lets one of several be picked, each with the icon of its worktree', async () => {
    const onOpenInNewWindow = vi.fn();
    const branches = [...baseProps.branches, { ref: 'main', path: '/repo', displayPath: '/repo', isMain: true }];
    const { container } = render(WorktreeBlockedModal, { ...baseProps, branches, onOpenInNewWindow });
    await fireEvent.click(container.querySelector('.color-select-btn')!);
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map(o => [o.textContent?.trim(), !!o.querySelector('.codicon-home'), !!o.querySelector('.codicon-worktree')]))
      .toEqual([['feature/x', false, true], ['main', true, false]]);
    await fireEvent.click(options[1]);
    expect(container.querySelector('.folder-path')?.textContent).toBe('/repo');
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onOpenInNewWindow).toHaveBeenCalledWith('/repo');
  });

  it('renders branch ref and worktree path', () => {
    const { container } = render(WorktreeBlockedModal, baseProps);
    const text = container.textContent ?? '';
    expect(text).toContain('feature/x');
    expect(text).toContain('~/feature-x');
    expect(container.querySelector('.folder-name')?.textContent).toBe('feature-x');
  });

  it('tells the main worktree apart, by its icon and in words', () => {
    const shown = (isMain: boolean) => {
      const { container } = render(WorktreeBlockedModal, { ...baseProps, branches: [{ ...baseProps.branches[0], isMain }] });
      return [container.querySelector('.modal-pill .codicon')!.classList[1], container.querySelector('.modal-desc')!.textContent];
    };
    expect(shown(true)).toEqual(['codicon-home', 'This branch is already checked out in the main worktree.']);
    expect(shown(false)).toEqual(['codicon-worktree', 'This branch is already checked out in another worktree.']);
  });

  it('copies the path and shows the folder, staying open', async () => {
    const props = { ...baseProps, onCopyPath: vi.fn(), onReveal: vi.fn(), onClose: vi.fn() };
    const { getByLabelText } = render(WorktreeBlockedModal, props);
    await fireEvent.click(getByLabelText('Copy Path'));
    await fireEvent.click(getByLabelText('Reveal in File Explorer'));
    expect([props.onCopyPath, props.onReveal, props.onClose].map(f => f.mock.calls.length)).toEqual([1, 1, 0]);
  });
});
