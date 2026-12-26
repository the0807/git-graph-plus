import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { UndoPlan } from '../../../../../src/git/types';
import { replyToLatest } from '../../../__tests__/host-reply';
import UndoModal from '../UndoModal.svelte';

const RESET: Extract<UndoPlan, { kind: 'reset' }> = {
  kind: 'reset', action: 'commit', message: 'commit: two', mode: 'soft', branch: 'main', from: 'b'.repeat(40), to: 'a'.repeat(40), pushedTo: null,
};

async function mount(plan: UndoPlan | null) {
  const onClose = vi.fn();
  const onUndo = vi.fn();
  const { container } = render(UndoModal, { onClose, onUndo });
  expect(container.querySelector<HTMLButtonElement>('.primary')!.disabled).toBe(true);
  replyToLatest('getUndoPlan', 'undoPlanData', { plan });
  await Promise.resolve();
  await tick();
  return { container, text: container.textContent ?? '', onClose, onUndo, run: container.querySelector<HTMLButtonElement>('.primary') };
}

describe('UndoModal', () => {
  it('shows what is undone and sends the plan back as it came', async () => {
    const { text, run, onUndo } = await mount(RESET);
    expect(text).toContain('commit: two');
    expect(text).toContain('stay staged');
    // Outside the part that scrolls.
    expect(run!.closest('.undo-content')).toBeNull();
    await fireEvent.click(run!);
    expect(onUndo).toHaveBeenCalledWith(RESET);
  });

  it('warns when the upstream has it, and that a hard reset lost its changes', async () => {
    expect((await mount(RESET)).container.querySelector('.modal-warning')).toBeNull();
    expect((await mount({ ...RESET, pushedTo: 'refs/remotes/origin/main' })).text).toContain("'origin/main'");
    expect((await mount({ ...RESET, action: 'reset', mode: 'keep' })).text).toContain("don't come back");
  });

  it('names the branch a checkout goes back to', async () => {
    const { container } = await mount({ kind: 'checkout', message: 'checkout: moving from main to x', from: 'b', to: 'main', detached: false });
    expect(container.querySelector('.modal-pill--target')?.textContent).toContain('main');
  });

  it('only closes when there is nothing it can undo', async () => {
    const plans: Array<UndoPlan | null> = [null, { kind: 'none', reason: 'empty' }, { kind: 'none', reason: 'busy' }, { kind: 'none', reason: 'unsupported', message: 'clone: from x' }];
    for (const plan of plans) {
      const { container, run, onClose } = await mount(plan);
      expect(run).toBeNull();
      await fireEvent.click(container.querySelector('.form-actions button')!);
      expect(onClose).toHaveBeenCalledTimes(1);
    }
  });
});
