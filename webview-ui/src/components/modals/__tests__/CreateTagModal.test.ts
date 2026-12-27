import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import CreateTagModal from '../CreateTagModal.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { setRemotes, pickRemote, answerPushCheck } from './tag-remotes.helpers';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

beforeEach(() => {
  branchStore.setData({ head: { detached: false, hash: '' }, branches: [], tags: [], remotes: [], stashes: [], worktrees: [] });
});

describe('CreateTagModal — defaults store', () => {
  it('initializes push from defaultsStore.current.createTag.push', () => {
    setRemotes(['origin']);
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
    setRemotes(['origin']);
    const onCreate = vi.fn();
    const { container } = render(CreateTagModal, { startPoint: 'abc1234', onClose: vi.fn(), onCreate });
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(submit.disabled).toBe(true);
    await fireEvent.input(container.querySelector<HTMLInputElement>('#create-tag-name')!, { target: { value: 'v2.0' } });
    await fireEvent.click(submit);
    await fireEvent.input(container.querySelector<HTMLTextAreaElement>('#create-tag-message')!, { target: { value: 'release notes' } });
    await fireEvent.click(container.querySelector<HTMLInputElement>('.modal-checkbox input[type="checkbox"]')!);
    await fireEvent.click(submit);
    expect(onCreate.mock.calls).toEqual([['v2.0', '', 'abc1234', { remote: 'origin' }], ['v2.0', 'release notes', 'abc1234', undefined]]);
  });

  async function open(startPoint = 'abc1234') {
    const onCreate = vi.fn();
    const { container } = render(CreateTagModal, { startPoint, onClose: vi.fn(), onCreate });
    await fireEvent.input(container.querySelector('#create-tag-name')!, { target: { value: 'v1' } });
    const submit = async () => {
      await fireEvent.click(container.querySelector('button.primary')!);
      return onCreate.mock.lastCall![3] as unknown;
    };
    const boxes = () => [...container.querySelectorAll<HTMLInputElement>('.modal-checkbox input')];
    return { container, submit, boxes, warning: () => container.querySelector('.modal-warning')?.textContent ?? '' };
  }

  it('offers no push without a remote', async () => {
    const { container, submit, boxes } = await open();
    expect(boxes()).toEqual([]);
    expect(container.querySelector('button.primary')!.textContent).toBe('Create');
    expect(await submit()).toBeUndefined();
  });

  it('pushes to the remote git pushes to, not to all, unless another is picked', async () => {
    setRemotes(['origin', 'upstream', 'fork'], 'fork');
    const { container, submit } = await open();
    expect(await submit()).toEqual({ remote: 'fork' });
    await pickRemote(container, 'upstream');
    expect(await submit()).toEqual({ remote: 'upstream' });
    await pickRemote(container, 'All remotes');
    expect(await submit()).toEqual({});
  });

  it('warns about a commit the remote lacks, and can push the commits first', async () => {
    setRemotes(['origin', 'fork'], undefined, 'origin/main');
    const { container, submit, boxes, warning } = await open();
    await answerPushCheck({ origin: 2 }, ['main']);
    expect(warning()).toContain('origin');
    expect(await submit()).toEqual({ remote: 'origin' });
    // With the other options, not in the footer, where the spacing differs.
    expect(container.querySelector('.modal-footer')!.contains(boxes()[1])).toBe(false);
    await fireEvent.click(boxes()[1]);
    expect(warning()).toBe('');
    expect(await submit()).toEqual({ remote: 'origin', commitsFirst: { branch: 'main', toUpstream: true } });

    // The other remote has it: nothing to push first, though the box was checked.
    await pickRemote(container, 'fork');
    await answerPushCheck({}, []);
    expect(boxes()).toHaveLength(1);
    expect(await submit()).toEqual({ remote: 'fork' });
  });

  it('pushes the commits of a branch that is not checked out, named, and picked when several have them', async () => {
    setRemotes(['origin']);
    const { container, submit, boxes } = await open();
    await answerPushCheck({ origin: 1 }, ['feature/x']);
    expect(boxes()[1].parentElement!.textContent).toContain('feature/x');
    await fireEvent.click(boxes()[1]);
    expect(container.querySelector('.color-select')).toBeNull();
    expect(await submit()).toEqual({ remote: 'origin', commitsFirst: { branch: 'feature/x', toUpstream: false } });

    const several = await open('def5678');
    await answerPushCheck({ origin: 1 }, ['feature/x', 'feature/y']);
    await fireEvent.click(several.boxes()[1]);
    // Above the fields, as in the other modals, not between the checkboxes.
    const select = several.container.querySelector('.color-select')!;
    expect(select.compareDocumentPosition(several.container.querySelector('#create-tag-name')!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await pickRemote(several.container, 'feature/y');
    expect(await several.submit()).toEqual({ remote: 'origin', commitsFirst: { branch: 'feature/y', toUpstream: false } });
  });

  it('only warns when no branch has the commit, or for all remotes', async () => {
    setRemotes(['origin', 'fork']);
    const { container, boxes, warning } = await open();
    await answerPushCheck({ origin: 1 }, []);
    expect(warning()).toContain('origin');
    expect(boxes()).toHaveLength(1);
    await pickRemote(container, 'All remotes');
    await answerPushCheck({ fork: 3 }, ['main']);
    expect(warning()).toContain('fork');
    expect(warning()).not.toContain('origin');
    expect(boxes()).toHaveLength(1);
  });
});
