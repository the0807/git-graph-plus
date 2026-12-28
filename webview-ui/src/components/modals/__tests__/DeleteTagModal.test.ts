import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import DeleteTagModal from '../DeleteTagModal.svelte';
import { rangeRequests } from './commit-range.helpers';
import { setRemotes, pickRemote } from './tag-remotes.helpers';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

const baseProps = { tagName: 'v1.0', onClose: vi.fn(), onDelete: vi.fn() };

beforeEach(() => { setRemotes(['origin']); });

const WARNING = 'The tag will also be deleted from';

describe('DeleteTagModal', () => {
  it('renders the tag name in a danger pill, not inside the description HTML', () => {
    const { container } = render(DeleteTagModal, baseProps);
    expect(container.querySelector('.modal-context-card .modal-pill--danger')?.textContent).toContain('v1.0');
    expect(container.querySelector('.modal-desc')?.innerHTML).not.toContain('v1.0');
  });

  it('shows the remote checkbox only in a repository with remotes', () => {
    setRemotes([]);
    const noRemote = render(DeleteTagModal, baseProps);
    expect(noRemote.container.querySelector('.modal-checkbox')).toBeNull();
    noRemote.unmount();

    setRemotes(['origin']);
    const hasRemote = render(DeleteTagModal, baseProps);
    expect(hasRemote.container.querySelector('.modal-checkbox')).not.toBeNull();
  });

  it('deletes the remote tag only when its box is checked, which shows a warning', async () => {
    const onDelete = vi.fn();
    const { container } = render(DeleteTagModal, { ...baseProps, onDelete });
    const submit = container.querySelector<HTMLButtonElement>('button.danger-btn')!;
    expect(container.textContent).not.toContain(WARNING);
    await fireEvent.click(submit);
    await fireEvent.click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    expect(container.textContent).toContain(WARNING);
    await fireEvent.click(submit);
    expect(onDelete.mock.calls).toEqual([[undefined], [{ remote: 'origin' }]]);
  });

  it('initializes deleteRemote from store, checkbox checked and banner shown when deleteRemote default is true', () => {
    defaultsStore.current.deleteTag = { deleteRemote: true };
    const { container } = render(DeleteTagModal, baseProps);
    const box = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.checked).toBe(true);
    const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
    expect(alerts.some(el => el.textContent?.includes(WARNING))).toBe(true);
  });

  it('ignores the deleteRemote default when the tag has no remote (no warning, passes nothing)', async () => {
    setRemotes([]);
    defaultsStore.current.deleteTag = { deleteRemote: true };
    const onDelete = vi.fn();
    const { container } = render(DeleteTagModal, { ...baseProps, onDelete });
    const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
    expect(alerts.every(el => !el.textContent?.includes(WARNING))).toBe(true);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onDelete).toHaveBeenCalledWith(undefined);
  });

  it('asks which remote to delete from when there are several, starting on the one git pushes to', async () => {
    setRemotes(['origin', 'fork'], 'fork');
    const onDelete = vi.fn();
    const { container } = render(DeleteTagModal, { ...baseProps, onDelete });
    expect(container.querySelector('.color-select')).toBeNull();
    await fireEvent.click(container.querySelector('input[type="checkbox"]')!);
    expect(container.querySelector('.modal-warning')!.textContent).toContain("'fork'");
    const submit = () => fireEvent.click(container.querySelector('button.danger-btn')!);
    await submit();
    await pickRemote(container, 'All remotes');
    expect(container.querySelector('.modal-warning')!.textContent).toContain('all remotes');
    await submit();
    expect(onDelete.mock.calls).toEqual([[{ remote: 'fork' }], [{}]]);
  });
});

it('lists the commits only the tag has', () => {
  render(DeleteTagModal, baseProps);
  expect(rangeRequests()).toEqual([{ kind: 'onlyOn', refs: ['refs/tags/v1.0'] }]);
});
