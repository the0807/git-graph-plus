import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import CreateTagModal from '../CreateTagModal.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

beforeEach(() => {
  branchStore.setData({ head: { detached: false, hash: '' }, branches: [], tags: [], remotes: [], stashes: [], worktrees: [] });
});

describe('CreateTagModal — defaults store', () => {
  it('initializes push from defaultsStore.current.createTag.push', () => {
    defaultsStore.current.createTag = { push: false };
    const { container } = render(CreateTagModal, {
      startPoint: 'main',
      onClose: vi.fn(),
      onCreate: vi.fn(),
    });
    const pushCheckbox = container.querySelector<HTMLInputElement>('.modal-checkbox input[type="checkbox"]')!;
    expect(pushCheckbox.checked).toBe(false);
  });
});

describe('CreateTagModal', () => {
  it('refuses a name a tag or branch already has, or that git would reject', async () => {
    branchStore.setData({
      head: { detached: false, hash: '' }, remotes: [], stashes: [], worktrees: [],
      branches: [{ name: 'release', current: false, ahead: 0, behind: 0, hash: 'abc' }],
      tags: [{ name: 'v1.0', hash: 'abc', isAnnotated: false }],
    });
    const { container } = render(CreateTagModal, { startPoint: 'main', onClose: vi.fn(), onCreate: vi.fn() });
    for (const [name, why] of [['v1.0', 'already exists'], ['release', "A branch named 'release' already exists."], ['bad:name', '']]) {
      await fireEvent.input(container.querySelector<HTMLInputElement>('#create-tag-name')!, { target: { value: name } });
      expect(container.querySelector('.modal-warning')?.textContent, name).toContain(why);
      expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled, name).toBe(true);
    }
  });

  it('needs a name, then passes it with the message, start point and push choice', async () => {
    const onCreate = vi.fn();
    const { container } = render(CreateTagModal, { startPoint: 'abc1234', onClose: vi.fn(), onCreate });
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(submit.disabled).toBe(true);
    await fireEvent.input(container.querySelector<HTMLInputElement>('#create-tag-name')!, { target: { value: 'v2.0' } });
    await fireEvent.click(submit);
    await fireEvent.input(container.querySelector<HTMLTextAreaElement>('#create-tag-message')!, { target: { value: 'release notes' } });
    await fireEvent.click(container.querySelector<HTMLInputElement>('.modal-checkbox input[type="checkbox"]')!);
    await fireEvent.click(submit);
    expect(onCreate.mock.calls).toEqual([['v2.0', '', 'abc1234', true], ['v2.0', 'release notes', 'abc1234', false]]);
  });
});
