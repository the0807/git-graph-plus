import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import RevertModal from '../RevertModal.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';
import { postFromHost } from '../../../__tests__/host-reply';

const baseProps = {
  commit: { hash: 'abcdef1234567890', abbreviatedHash: 'abcdef1', subject: '' },
  branch: 'main',
  onClose: vi.fn(),
  onRevert: vi.fn(),
};

describe('RevertModal — payload', () => {
  it('commits without a push by default, and passes either choice; --no-commit hides the push', async () => {
    const onRevert = vi.fn();
    const { container } = render(RevertModal, { ...baseProps, onRevert });
    const boxes = () => container.querySelectorAll<HTMLInputElement>('label.modal-checkbox input[type="checkbox"]');
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    await fireEvent.click(submit);
    expect(boxes()).toHaveLength(2);
    await fireEvent.click(boxes()[1]!); // pushAfter
    await fireEvent.click(submit);
    await fireEvent.click(boxes()[0]!); // noCommit
    expect(boxes()).toHaveLength(1);
    await fireEvent.click(submit);
    expect(onRevert.mock.calls.map(c => c[0])).toEqual([
      { noCommit: false, pushAfter: false }, { noCommit: false, pushAfter: true }, { noCommit: true, pushAfter: false },
    ]);
  });

  it('renders "1 commit" and the branch in the context card, and the commit in the list', () => {
    const { container } = render(RevertModal, { ...baseProps, commit: { ...baseProps.commit, subject: 'Fix login redirect' } });
    expect(container.querySelector('.commit-list-hash')!.textContent).toBe('abcdef1');
    expect(container.querySelector('.commit-list-subject')!.textContent).toBe('Fix login redirect');
    const text = container.querySelector('.modal-context-card')?.textContent ?? '';
    expect(text).toContain('1 commit');
    expect(text).not.toContain('abcdef1');
    expect(text).toContain('main');
  });
});

describe('RevertModal — conflict prediction', () => {
  it('posts a predictConflicts request on mount', () => {
    globalThis.__postedMessages = [];
    render(RevertModal, baseProps);
    const predictMsg = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'predictConflicts'
    );
    expect(predictMsg).toBeDefined();
    const payload = (predictMsg!.data as { payload: Record<string, string> }).payload;
    expect(payload.ours).toBe('HEAD');
    expect(payload.theirs).toBe('abcdef1234567890^');
    expect(payload.mergeBase).toBe('abcdef1234567890');
    expect(typeof payload.requestId).toBe('string');
  });

  it('renders the warning state when prediction reports conflicts', async () => {
    const { container } = render(RevertModal, baseProps);
    const requestId = (globalThis.__postedMessages.at(-1)!.data as { payload: { requestId: string } }).payload.requestId;
    postFromHost('conflictPrediction', { hasConflict: true, files: ['a.ts', 'b.ts'], requestId });
    await waitFor(() => {
      expect(container.querySelector('.modal-status.is-warning')).not.toBeNull();
    });
  });
});

describe('RevertModal — defaults store', () => {
  it('initializes pushAfter checkbox from defaultsStore', () => {
    defaultsStore.current.revert = { noCommit: false, pushAfter: true };
    const { container } = render(RevertModal, baseProps);
    const boxes = container.querySelectorAll<HTMLInputElement>('label.modal-checkbox input[type="checkbox"]');
    expect(boxes[1]!.checked).toBe(true);
  });
});

describe('RevertModal - the conflicts it warns of', () => {
  it('opens their list with Enter, which does not revert', async () => {
    const onRevert = vi.fn();
    const { container } = render(RevertModal, { ...baseProps, onRevert });
    const requestId = (globalThis.__postedMessages.at(-1)!.data as { payload: { requestId: string } }).payload.requestId;
    postFromHost('conflictPrediction', { hasConflict: true, files: ['a.ts'], requestId });
    const trigger = await waitFor(() => {
      const el = container.querySelector<HTMLElement>('.conflict-files-trigger[role]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(trigger.closest('[role="status"]')).not.toBeNull();
    await fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(onRevert).not.toHaveBeenCalled();
  });
});
