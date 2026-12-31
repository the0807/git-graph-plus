import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import ManageRemotesModal from '../ManageRemotesModal.svelte';

const remotes = [
  { name: 'origin', fetchUrl: 'https://github.com/a/b.git', pushUrl: 'https://github.com/a/b.git' },
  { name: 'gitlab', fetchUrl: 'git@gitlab.com:a/b.git', pushUrl: 'git@gitlab.com:a/b.git' },
];

function props(overrides: Record<string, unknown> = {}) {
  return { remotes, onClose: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn(), onSetUrl: vi.fn(), onOpenInBrowser: vi.fn(), ...overrides };
}

function row(container: HTMLElement, name: string): HTMLElement {
  return container.querySelector<HTMLElement>(`li[data-remote="${name}"]`)!;
}

function addInputs(container: HTMLElement) {
  const inputs = container.querySelectorAll<HTMLInputElement>('.remote-add input.modal-input');
  return { name: inputs[0], url: inputs[1] };
}

describe('ManageRemotesModal', () => {
  it('lists every remote with its URL', () => {
    const { container } = render(ManageRemotesModal, props());
    expect(row(container, 'origin').textContent).toContain('https://github.com/a/b.git');
    expect(row(container, 'gitlab').textContent).toContain('git@gitlab.com:a/b.git');
  });

  it('hides the login in a URL, except in the field that edits it', async () => {
    const url = 'https://me:secret@host/a/b.git';
    const { container } = render(ManageRemotesModal, props({ remotes: [{ name: 'origin', fetchUrl: url, pushUrl: url }] }));
    expect(row(container, 'origin').textContent).toContain('https://***@host/a/b.git');
    await fireEvent.click(row(container, 'origin').querySelector('.codicon-edit')!.closest('button')!);
    expect(row(container, 'origin').querySelector('input')!.value).toBe(url);
  });

  it('shows an empty state when there are no remotes', () => {
    const { container } = render(ManageRemotesModal, props({ remotes: [] }));
    expect(container.querySelector('.remote-list')).toBeNull();
    expect(container.querySelector('.remote-empty')).not.toBeNull();
  });

  it('adds a remote with trimmed values, and clears the form once the remote is there', async () => {
    const onAdd = vi.fn();
    const { container, rerender } = render(ManageRemotesModal, props({ onAdd }));
    const { name, url } = addInputs(container);
    const primary = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(primary.disabled).toBe(true);
    await fireEvent.input(name, { target: { value: ' bitbucket ' } });
    await fireEvent.input(url, { target: { value: ' https://bitbucket.org/a/b.git ' } });
    expect(primary.disabled).toBe(false);
    await fireEvent.click(primary);
    expect(onAdd).toHaveBeenCalledWith('bitbucket', 'https://bitbucket.org/a/b.git');
    // Until git has added it, a failure must not lose what was typed.
    expect(name.value).toBe(' bitbucket ');
    await rerender(props({ onAdd, remotes: [...remotes, { name: 'bitbucket', fetchUrl: 'x', pushUrl: 'x' }] }));
    expect(name.value).toBe('');
    expect(url.value).toBe('');
  });

  it('Enter in the url field adds the remote', async () => {
    const onAdd = vi.fn();
    const { container } = render(ManageRemotesModal, props({ onAdd }));
    const { name, url } = addInputs(container);
    await fireEvent.input(name, { target: { value: 'fork' } });
    await fireEvent.input(url, { target: { value: 'https://x/y.git' } });
    await fireEvent.keyDown(url, { key: 'Enter' });
    expect(onAdd).toHaveBeenCalledWith('fork', 'https://x/y.git');
  });

  it('blocks a duplicate or invalid name', async () => {
    const onAdd = vi.fn();
    const { container } = render(ManageRemotesModal, props({ onAdd }));
    const { name, url } = addInputs(container);
    const primary = container.querySelector<HTMLButtonElement>('button.primary')!;
    await fireEvent.input(url, { target: { value: 'https://x/y.git' } });

    await fireEvent.input(name, { target: { value: 'origin' } });
    expect(primary.disabled).toBe(true);
    expect(container.querySelector('.remote-error')?.textContent).toContain('origin');

    await fireEvent.input(name, { target: { value: 'my remote' } });
    expect(primary.disabled).toBe(true);
    expect(container.querySelector('.remote-error')).not.toBeNull();

    await fireEvent.input(name, { target: { value: '-x' } });
    expect(primary.disabled).toBe(true);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('removing a remote asks for confirmation first', async () => {
    const onRemove = vi.fn();
    const { container } = render(ManageRemotesModal, props({ onRemove }));
    const r = row(container, 'gitlab');
    await fireEvent.click(r.querySelector<HTMLButtonElement>('.remote-btn--danger')!);
    expect(onRemove).not.toHaveBeenCalled();
    await fireEvent.click(row(container, 'gitlab').querySelector<HTMLButtonElement>('.remote-confirm')!);
    expect(onRemove).toHaveBeenCalledWith('gitlab');
  });

  it('edits the address as configured, not as git rewrites it', async () => {
    const onSetUrl = vi.fn();
    const rewritten = { name: 'origin', fetchUrl: 'git@github.com:a/b.git', pushUrl: 'git@github.com:a/b.git', configuredUrl: 'gh:a/b.git' };
    const { container, rerender } = render(ManageRemotesModal, props({ onSetUrl, remotes: [rewritten] }));
    const edit = async () => {
      await fireEvent.click(row(container, 'origin').querySelector('.codicon-edit')!.closest('button')!);
      return row(container, 'origin').querySelector<HTMLInputElement>('.remote-edit-input')!;
    };
    let input = await edit();
    expect(input.value).toBe('gh:a/b.git');
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSetUrl).not.toHaveBeenCalled();

    input = await edit();
    await fireEvent.input(input, { target: { value: 'git@github.com:a/b.git' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSetUrl).toHaveBeenCalledWith('origin', 'git@github.com:a/b.git');
    // The address git uses is the same as before; the configured one is not.
    await rerender(props({ onSetUrl, remotes: [{ ...rewritten, configuredUrl: undefined }] }));
    expect(container.querySelector('.remote-edit-input')).toBeNull();
  });

  it('editing a URL sends setRemoteUrl only when it changed', async () => {
    const onSetUrl = vi.fn();
    const { container, rerender } = render(ManageRemotesModal, props({ onSetUrl }));
    const editBtn = () => row(container, 'origin').querySelector('.codicon-edit')!.closest('button')!;

    // Unchanged URL: saving is a no-op.
    await fireEvent.click(editBtn());
    let input = row(container, 'origin').querySelector<HTMLInputElement>('.remote-edit-input')!;
    expect(input.value).toBe('https://github.com/a/b.git');
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSetUrl).not.toHaveBeenCalled();

    await fireEvent.click(editBtn());
    input = row(container, 'origin').querySelector<HTMLInputElement>('.remote-edit-input')!;
    await fireEvent.input(input, { target: { value: 'git@github.com:a/b.git' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSetUrl).toHaveBeenCalledWith('origin', 'git@github.com:a/b.git');
    // Until git has taken it, a refused URL must not lose what was typed.
    await rerender(props({ onSetUrl, remotes: [...remotes] }));
    expect(row(container, 'origin').querySelector<HTMLInputElement>('.remote-edit-input')?.value).toBe('git@github.com:a/b.git');
    await rerender(props({ onSetUrl, remotes: [{ ...remotes[0], fetchUrl: 'git@github.com:a/b.git' }, remotes[1]] }));
    expect(row(container, 'origin').querySelector('.remote-edit-input')).toBeNull();
  });

  it('Escape while editing cancels the edit without closing the modal', async () => {
    const onClose = vi.fn();
    const onSetUrl = vi.fn();
    const { container } = render(ManageRemotesModal, props({ onClose, onSetUrl }));
    await fireEvent.click(row(container, 'origin').querySelector('.codicon-edit')!.closest('button')!);
    const input = row(container, 'origin').querySelector<HTMLInputElement>('.remote-edit-input')!;
    await fireEvent.keyDown(input, { key: 'Escape' });
    expect(row(container, 'origin').querySelector('.remote-edit-input')).toBeNull();
    expect(onSetUrl).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('opens the clicked remote in the browser', async () => {
    const onOpenInBrowser = vi.fn();
    const { container } = render(ManageRemotesModal, props({ onOpenInBrowser }));
    await fireEvent.click(row(container, 'gitlab').querySelector('.codicon-link-external')!.closest('button')!);
    expect(onOpenInBrowser).toHaveBeenCalledWith('gitlab');
  });
});
