import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import ResetModal from '../ResetModal.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';
import { postFromHost } from '../../../__tests__/host-reply';

const baseProps = {
  hash: 'abcdef1234567890',
  branchName: 'main',
  onConfirm: vi.fn(),
  onClose: vi.fn(),
};

describe('ResetModal', () => {
  it('default mode is mixed when no defaultMode prop', async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const { container } = render(ResetModal, { ...baseProps, onConfirm, onClose });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onConfirm).toHaveBeenCalledWith('mixed');
    expect(onClose).toHaveBeenCalled();
  });

  it('respects defaultMode prop (soft)', async () => {
    const onConfirm = vi.fn();
    const { container } = render(ResetModal, { ...baseProps, onConfirm, defaultMode: 'soft' });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onConfirm).toHaveBeenCalledWith('soft');
  });

  it('switching mode via dropdown propagates to onConfirm', async () => {
    const onConfirm = vi.fn();
    const { container } = render(ResetModal, { ...baseProps, onConfirm });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const opts = container.querySelectorAll<HTMLButtonElement>('.color-select-option');
    const hardOpt = Array.from(opts).find(o => o.querySelector('.modal-flag-badge')?.textContent === '--hard')!;
    await fireEvent.click(hardOpt);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onConfirm).toHaveBeenCalledWith('hard');
  });

  it('only hard mode warns and turns the reset button red', () => {
    for (const defaultMode of ['soft', 'mixed', 'hard'] as const) {
      const { container, unmount } = render(ResetModal, { ...baseProps, defaultMode });
      const hard = defaultMode === 'hard';
      expect(container.querySelector('.form-actions button.danger-btn') !== null, defaultMode).toBe(hard);
      expect(container.querySelector('.form-actions button.primary') !== null, defaultMode).toBe(!hard);
      expect(container.querySelector('.warning-message') !== null, defaultMode).toBe(hard);
      unmount();
    }
  });

  it('renders short hash and branch name in the context card', () => {
    const { container } = render(ResetModal, baseProps);
    const text = container.querySelector('.modal-context-card')?.textContent ?? '';
    expect(text).toContain('abcdef1');
    expect(text).toContain('main');
  });

  it('omits the branch pill when branchName is not provided', () => {
    const { container } = render(ResetModal, { ...baseProps, branchName: undefined });
    const text = container.querySelector('.modal-context-card')?.textContent ?? '';
    expect(text).not.toContain('main');
    expect(text).toContain('abcdef1');
  });

  it('initializes reset mode from defaultsStore', async () => {
    defaultsStore.current.reset = { mode: 'hard' };
    const onConfirm = vi.fn();
    const { container } = render(ResetModal, { ...baseProps, onConfirm });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onConfirm).toHaveBeenCalledWith('hard');
  });

  describe('lost-commits warning', () => {
    async function renderWithImpact(impact: { lost: number; isAncestor: boolean }) {
      globalThis.__postedMessages = [];
      const { container } = render(ResetModal, baseProps);
      const req = globalThis.__postedMessages.map(m => m.data as { type: string; payload: { ref: string; requestId: string } })
        .find(m => m.type === 'getResetImpact')!;
      expect(req.payload.ref).toBe('abcdef1234567890');
      postFromHost('resetImpact', { requestId: req.payload.requestId, ...impact });
      await tick();
      return container;
    }

    it('warns when the target is outside the branch history', async () => {
      const container = await renderWithImpact({ lost: 3, isAncestor: false });
      const warning = container.querySelector('.modal-warning')!;
      expect(warning.textContent).toContain("'main' has 3 commit(s)");
    });

    it('stays quiet for an ancestor (a plain undo of the last commits)', async () => {
      const container = await renderWithImpact({ lost: 3, isAncestor: true });
      expect(container.querySelector('.modal-warning')).toBeNull();
    });

    it('ignores a response for another request', async () => {
      const { container } = render(ResetModal, baseProps);
      postFromHost('resetImpact', { requestId: 'other', lost: 5, isAncestor: false });
      await tick();
      expect(container.querySelector('.modal-warning')).toBeNull();
    });
  });
});

function rangeRequests() {
  return globalThis.__postedMessages.map(m => m.data as { type: string; payload: { range: unknown } })
    .filter(m => m.type === 'getCommitRange').map(m => m.payload.range);
}

describe('ResetModal — commits leaving the branch', () => {
  it('lists the branch\'s commits the target does not have', () => {
    render(ResetModal, baseProps);
    expect(rangeRequests().at(-1)).toEqual({ kind: 'between', from: 'abcdef1234567890', to: 'HEAD' });
  });
});
