import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import ResetModal from '../ResetModal.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';
import { postFromHost } from '../../../__tests__/host-reply';
import { expectEnterDoesNotRun } from '../../../__tests__/enter-guard';

const baseProps = {
  hash: 'abcdef1234567890',
  branchName: 'main',
  onConfirm: vi.fn(),
  onClose: vi.fn(),
};

beforeEach(() => {
  i18n.setLocale('en');
});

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

  it('respects defaultMode prop (hard)', async () => {
    const onConfirm = vi.fn();
    const { container } = render(ResetModal, { ...baseProps, onConfirm, defaultMode: 'hard' });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onConfirm).toHaveBeenCalledWith('hard');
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

  it('hard mode turns the reset button red; soft keeps it primary', async () => {
    const hard = render(ResetModal, { ...baseProps, defaultMode: 'hard' });
    expect(hard.container.querySelector('.form-actions button.danger-btn')).not.toBeNull();
    expect(hard.container.querySelector('.form-actions button.primary')).toBeNull();
    hard.unmount();
    const soft = render(ResetModal, { ...baseProps, defaultMode: 'soft' });
    expect(soft.container.querySelector('.form-actions button.primary')).not.toBeNull();
    expect(soft.container.querySelector('.form-actions button.danger-btn')).toBeNull();
  });

  it('hard mode displays a warning message', async () => {
    const { container } = render(ResetModal, { ...baseProps, defaultMode: 'hard' });
    expect(container.querySelector('.warning-message')).not.toBeNull();
  });

  it('mixed mode does not display a warning message', async () => {
    const { container } = render(ResetModal, { ...baseProps, defaultMode: 'mixed' });
    expect(container.querySelector('.warning-message')).toBeNull();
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

  it('cancel fires onClose, not onConfirm', async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    const { container } = render(ResetModal, { ...baseProps, onClose, onConfirm });
    const buttons = container.querySelectorAll('button');
    await fireEvent.click(buttons[buttons.length - 2]);
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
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

describe('ResetModal — Enter does not run it', () => {
  it('leaves the cfirm to a click', async () => {
    const action = vi.fn();
    const { container } = render(ResetModal, { ...baseProps, defaultMode: 'hard' as const, onConfirm: action });
    await expectEnterDoesNotRun(container, action);
  });
});
