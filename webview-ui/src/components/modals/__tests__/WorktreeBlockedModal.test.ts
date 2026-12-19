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

  it('renders branch ref and worktree path', () => {
    const { container } = render(WorktreeBlockedModal, baseProps);
    const text = container.textContent ?? '';
    expect(text).toContain('feature/x');
    expect(text).toContain('/repo/worktrees/feature-x');
  });
});
