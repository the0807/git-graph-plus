import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import WorktreeBlockedModal from '../WorktreeBlockedModal.svelte';

const baseProps = {
  branchRef: 'feature/x',
  displayPath: '/repo/worktrees/feature-x',
  onClose: vi.fn(),
  onOpenInNewWindow: vi.fn(),
};

describe('WorktreeBlockedModal', () => {
  it('primary button fires onOpenInNewWindow', async () => {
    const onOpenInNewWindow = vi.fn();
    const { container } = render(WorktreeBlockedModal, { ...baseProps, onOpenInNewWindow });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onOpenInNewWindow).toHaveBeenCalled();
  });

  it('close (secondary) button fires onClose only', async () => {
    const onClose = vi.fn();
    const onOpenInNewWindow = vi.fn();
    const { container } = render(WorktreeBlockedModal, { ...baseProps, onClose, onOpenInNewWindow });
    // Modal adds an X header button; in-body order is: [close text button, primary].
    const closeBtn = container.querySelectorAll<HTMLButtonElement>('.form-actions button')[0];
    await fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalled();
    expect(onOpenInNewWindow).not.toHaveBeenCalled();
  });

  it('renders branch ref and worktree path', () => {
    const { container } = render(WorktreeBlockedModal, baseProps);
    const text = container.textContent ?? '';
    expect(text).toContain('feature/x');
    expect(text).toContain('/repo/worktrees/feature-x');
  });
});
