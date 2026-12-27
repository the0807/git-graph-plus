import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import PushTagModal from '../PushTagModal.svelte';
import { setRemotes, pickRemote, answerPushCheck } from './tag-remotes.helpers';

const baseProps = {
  tagName: 'v1.0.0',
  initialRemote: 'origin',
  onClose: vi.fn(),
  onPush: vi.fn(),
};

beforeEach(() => { setRemotes(['origin']); });

describe('PushTagModal', () => {
  it('with a single remote, sends it without offering a choice', async () => {
    const onPush = vi.fn();
    const { container } = render(PushTagModal, { ...baseProps, onPush });
    expect(container.querySelector('.color-select-btn')).toBeNull();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush).toHaveBeenCalledWith({ remote: 'origin' });
  });

  it('pushes to the remote it was opened for, another one, or all, picked below the card', async () => {
    setRemotes(['origin', 'fork']);
    const onPush = vi.fn();
    const { container } = render(PushTagModal, { ...baseProps, initialRemote: 'fork', onPush });
    const card = container.querySelector('.modal-context-card')!;
    const submit = () => fireEvent.click(container.querySelector('button.primary')!);
    expect(card.querySelector('.color-select')).toBeNull();
    for (const remote of ['fork', 'origin', 'All remotes']) {
      await pickRemote(container, remote);
      expect(card.querySelector('.modal-pill--target')!.textContent).toBe(remote);
      await submit();
    }
    expect(onPush.mock.calls).toEqual([[{ remote: 'fork' }], [{ remote: 'origin' }], [{}]]);
  });

  it('pushes all tags to one remote only', async () => {
    setRemotes(['origin', 'fork']);
    const { container } = render(PushTagModal, { ...baseProps, tagName: null });
    await fireEvent.click(container.querySelector('.color-select-btn')!);
    expect([...container.querySelectorAll('.color-select-option')].map(o => o.textContent!.trim())).toEqual(['origin', 'fork']);
  });

  it('renders the tag name in the context card', () => {
    const { container } = render(PushTagModal, baseProps);
    expect(container.querySelector('.modal-context-card')?.textContent).toContain('v1.0.0');
  });

  it('warns about a tag whose commit the remote lacks, and can push the commits first', async () => {
    setRemotes(['origin']);
    const onPush = vi.fn();
    const { container } = render(PushTagModal, { ...baseProps, onPush });
    await answerPushCheck({ origin: 2 }, ['main']);
    expect(container.querySelector('.modal-warning')!.textContent).toContain('origin');
    await fireEvent.click(container.querySelector('.modal-checkbox input')!);
    expect(container.querySelector('.modal-warning')).toBeNull();
    await fireEvent.click(container.querySelector('button.primary')!);
    expect(onPush).toHaveBeenCalledWith({ remote: 'origin', commitsFirst: { branch: 'main', toUpstream: false } });
  });

  it('checks no commit for all tags', () => {
    render(PushTagModal, { ...baseProps, tagName: null });
    expect(globalThis.__postedMessages).toEqual([]);
  });
});
