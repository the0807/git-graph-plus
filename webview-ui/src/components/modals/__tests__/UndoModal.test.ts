import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { UndoPlan } from '../../../../../src/git/types';
import { postFromHost, replyToLatest, settle } from '../../../__tests__/host-reply';
import UndoModal from '../UndoModal.svelte';

const RESET: Extract<UndoPlan, { kind: 'reset' }> = {
  kind: 'reset', action: 'commit', message: 'commit: two', mode: 'soft', branch: 'main', from: 'b'.repeat(40), to: 'a'.repeat(40), pushedTo: null,
};

/** Answer the lists of commits asked for and not answered yet. */
async function answerLists() {
  const asked = globalThis.__postedMessages.map(m => m.data as { type: string; payload: { requestId: string } }).filter(m => m.type === 'getCommitRange');
  for (const { payload } of asked) postFromHost('commitRangeData', { requestId: payload.requestId, commits: [], total: 0 });
  await settle();
  await tick();
}

async function mount(plan: UndoPlan | null) {
  const onClose = vi.fn();
  const onUndo = vi.fn();
  const { container } = render(UndoModal, { onClose, onUndo });
  expect(container.querySelector<HTMLButtonElement>('.primary')!.disabled).toBe(true);
  replyToLatest('getUndoPlan', 'undoPlanData', { plan });
  await settle();
  await tick();
  if (plan?.kind === 'reset') await answerLists();
  return { container, text: container.textContent ?? '', onClose, onUndo, run: container.querySelector<HTMLButtonElement>('.primary') };
}

describe('UndoModal', () => {
  it('shows what is undone and sends the plan back as it came', async () => {
    const { text, run, onUndo } = await mount(RESET);
    expect(text).toContain('commit: two');
    expect(text).toContain('stay staged');
    await fireEvent.click(run!);
    expect(onUndo).toHaveBeenCalledWith(RESET);
  });

  it('warns when the upstream has it, and that a hard reset lost its changes', async () => {
    expect((await mount(RESET)).container.querySelector('.modal-warning')).toBeNull();
    expect((await mount({ ...RESET, pushedTo: 'refs/remotes/origin/main' })).text).toContain("'origin/main'");
    expect((await mount({ ...RESET, action: 'reset', mode: 'keep' })).text).toContain("don't come back");
  });

  it('fades in the plan but not the buttons, which were there before', async () => {
    const { container } = await mount(RESET);
    expect(container.querySelector('.undo-plan.motion-content')).not.toBeNull();
    expect(container.querySelector('.form-actions')!.closest('.motion-content')).toBeNull();
  });

  it('waits for its lists of commits, to show itself in one step', async () => {
    const { container } = render(UndoModal, { onClose: vi.fn(), onUndo: vi.fn() });
    replyToLatest('getUndoPlan', 'undoPlanData', { plan: { ...RESET, pushedTo: 'refs/remotes/origin/main' } });
    await settle();
    await tick();
    const shown = () => [
      container.querySelector('.undo-loading') !== null, container.querySelector<HTMLElement>('.undo-plan')!.hidden,
      container.querySelector('.modal-warning') !== null, container.querySelector<HTMLButtonElement>('.primary')!.disabled,
    ];
    expect(shown()).toEqual([true, true, false, true]);
    await answerLists();
    expect(shown()).toEqual([false, false, true, false]);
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
