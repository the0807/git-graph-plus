import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/svelte';
import { tick } from 'svelte';
import AutosquashCommitModal from '../AutosquashCommitModal.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';

beforeEach(() => { i18n.setLocale('en'); globalThis.__postedMessages.length = 0; });
afterEach(() => cleanup());

const base = { commit: 'abcdef1234567890', subject: 'Fix the thing' };

function emitStaged(count: number) {
  window.dispatchEvent(new MessageEvent('message', {
    data: { type: 'uncommittedDiffData', payload: { staged: Array.from({ length: count }, (_, i) => ({ path: `f${i}.ts`, status: 'M' })), unstaged: [] } },
  }));
}

describe('AutosquashCommitModal', () => {
  it('requests the uncommitted diff on mount', () => {
    render(AutosquashCommitModal, { ...base, mode: 'fixup', onClose: vi.fn(), onConfirm: vi.fn() });
    const posted = globalThis.__postedMessages.map(m => m.data) as Array<{ type: string }>;
    expect(posted.some(p => p.type === 'getUncommittedDiff')).toBe(true);
  });

  it('shows the checking spinner and disables the button before a response arrives', () => {
    const { container } = render(AutosquashCommitModal, { ...base, mode: 'fixup', onClose: vi.fn(), onConfirm: vi.fn() });
    expect(container.querySelector('.spinner')).not.toBeNull();
    expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled).toBe(true);
  });

  it('previews a fixup! message in fixup mode', () => {
    const { getByText } = render(AutosquashCommitModal, { ...base, mode: 'fixup', onClose: vi.fn(), onConfirm: vi.fn() });
    expect(getByText('fixup! Fix the thing')).not.toBeNull();
  });

  it('previews a squash! message in squash mode', () => {
    const { getByText } = render(AutosquashCommitModal, { ...base, mode: 'squash', onClose: vi.fn(), onConfirm: vi.fn() });
    expect(getByText('squash! Fix the thing')).not.toBeNull();
  });

  it('warns and keeps the button disabled when nothing is staged', async () => {
    const { container } = render(AutosquashCommitModal, { ...base, mode: 'fixup', onClose: vi.fn(), onConfirm: vi.fn() });
    emitStaged(0);
    await tick();
    expect(container.querySelector('.spinner')).toBeNull();
    expect(container.querySelector('.staged-status.is-warning')).not.toBeNull();
    expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled).toBe(true);
  });

  it('enables the button and calls onConfirm when there are staged changes', async () => {
    const onConfirm = vi.fn();
    const { container } = render(AutosquashCommitModal, { ...base, mode: 'squash', onClose: vi.fn(), onConfirm });
    emitStaged(2);
    await tick();
    expect(container.querySelector('.staged-status.is-success')).not.toBeNull();
    const btn = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(btn.disabled).toBe(false);
    await fireEvent.click(btn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('re-requests the diff when the repo changes', async () => {
    render(AutosquashCommitModal, { ...base, mode: 'fixup', onClose: vi.fn(), onConfirm: vi.fn() });
    globalThis.__postedMessages.length = 0;
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'repoChanged' } }));
    await tick();
    const posted = globalThis.__postedMessages.map(m => m.data) as Array<{ type: string }>;
    expect(posted.some(p => p.type === 'getUncommittedDiff')).toBe(true);
  });
});

describe('AutosquashCommitModal — amend mode', () => {
  const amend = { ...base, mode: 'amend' as const, message: 'Fix the thing\n\nBody' };
  const textarea = (c: HTMLElement) => c.querySelector<HTMLTextAreaElement>('textarea')!;
  const primary = (c: HTMLElement) => c.querySelector<HTMLButtonElement>('button.primary')!;

  it('prefills the textarea with the target message in amend mode', () => {
    const { container } = render(AutosquashCommitModal, { ...amend, onClose: vi.fn(), onConfirm: vi.fn() });
    expect(textarea(container).value).toBe('Fix the thing\n\nBody');
    expect(container.querySelector('.preview-message')!.textContent).toBe('amend! Fix the thing\n\nFix the thing\n\nBody');
  });

  it('disables Create in amend mode with nothing staged and the message unchanged', async () => {
    const { container } = render(AutosquashCommitModal, { ...amend, onClose: vi.fn(), onConfirm: vi.fn() });
    emitStaged(0);
    await tick();
    expect(primary(container).disabled).toBe(true);
  });

  it('enables a message-only amend when the message changed', async () => {
    const { container, getByText } = render(AutosquashCommitModal, { ...amend, onClose: vi.fn(), onConfirm: vi.fn() });
    emitStaged(0);
    await fireEvent.input(textarea(container), { target: { value: 'New title' } });
    await tick();
    expect(primary(container).disabled).toBe(false);
    expect(getByText('Message only (no staged changes)')).not.toBeNull();
  });

  it('enables amend with staged changes even if the message is unchanged', async () => {
    const { container } = render(AutosquashCommitModal, { ...amend, onClose: vi.fn(), onConfirm: vi.fn() });
    emitStaged(2);
    await tick();
    expect(primary(container).disabled).toBe(false);
  });

  it('disables Create when the amend message is blank', async () => {
    const { container } = render(AutosquashCommitModal, { ...amend, onClose: vi.fn(), onConfirm: vi.fn() });
    emitStaged(2);
    await fireEvent.input(textarea(container), { target: { value: '   ' } });
    await tick();
    expect(primary(container).disabled).toBe(true);
  });

  it('passes the edited message to onConfirm', async () => {
    const onConfirm = vi.fn();
    const { container } = render(AutosquashCommitModal, { ...amend, onClose: vi.fn(), onConfirm });
    emitStaged(0);
    await fireEvent.input(textarea(container), { target: { value: '  New title \n' } });
    await tick();
    await fireEvent.click(primary(container));
    expect(onConfirm).toHaveBeenCalledWith('New title');
  });
});

describe('AutosquashCommitModal — amend mode edge cases', () => {
  const textarea = (c: HTMLElement) => c.querySelector<HTMLTextAreaElement>('textarea')!;
  const primary = (c: HTMLElement) => c.querySelector<HTMLButtonElement>('button.primary')!;

  it('focuses the message textarea when opened in amend mode', async () => {
    const { container } = render(AutosquashCommitModal, { ...base, mode: 'amend', message: 'Fix the thing', onClose: vi.fn(), onConfirm: vi.fn() });
    await tick();
    expect(document.activeElement).toBe(textarea(container));
  });

  it('re-prefills when the target message changes while open', async () => {
    const { container, rerender } = render(AutosquashCommitModal, { ...base, mode: 'amend', message: 'First', onClose: vi.fn(), onConfirm: vi.fn() });
    await rerender({ commit: 'fedcba0987654321', subject: 'Second', message: 'Second\n\nBody' });
    await tick();
    expect(textarea(container).value).toBe('Second\n\nBody');
    emitStaged(0);
    await tick();
    expect(primary(container).disabled).toBe(true);
  });

  it('treats a CRLF target message as unchanged after an edit back to the same text', async () => {
    const { container } = render(AutosquashCommitModal, { ...base, mode: 'amend', message: 'Title\r\n\r\nBody', onClose: vi.fn(), onConfirm: vi.fn() });
    emitStaged(0);
    await fireEvent.input(textarea(container), { target: { value: 'Title\n\nBody' } });
    await tick();
    expect(primary(container).disabled).toBe(true);
  });
});

