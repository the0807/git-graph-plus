import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import AddRemoteModal from '../AddRemoteModal.svelte';

const baseProps = { remotes: [{ name: 'origin' }], onClose: vi.fn(), onAdd: vi.fn() };

describe('AddRemoteModal', () => {
  it('needs both name and url, then passes them trimmed, on click or Enter', async () => {
    const onAdd = vi.fn();
    const { container } = render(AddRemoteModal, { ...baseProps, onAdd });
    const [name, url] = container.querySelectorAll<HTMLInputElement>('input.modal-input');
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(submit.disabled).toBe(true);
    await fireEvent.input(name, { target: { value: '  fork  ' } });
    await fireEvent.input(url, { target: { value: '   ' } });
    expect(submit.disabled).toBe(true);
    await fireEvent.keyDown(url, { key: 'Enter' });
    expect(onAdd).not.toHaveBeenCalled();
    await fireEvent.input(url, { target: { value: '  https://x  ' } });
    await fireEvent.click(submit);
    await fireEvent.keyDown(url, { key: 'Enter' });
    expect(onAdd.mock.calls).toEqual([['fork', 'https://x'], ['fork', 'https://x']]);
  });

  it('blocks a name that is taken or that git would refuse, saying why', async () => {
    const onAdd = vi.fn();
    const { container } = render(AddRemoteModal, { ...baseProps, onAdd });
    const [nameInput, urlInput] = container.querySelectorAll<HTMLInputElement>('input');
    await fireEvent.input(urlInput, { target: { value: 'https://x' } });
    for (const bad of ['origin', 'my fork']) {
      await fireEvent.input(nameInput, { target: { value: bad } });
      expect(container.querySelector('.modal-warning')).not.toBeNull();
      expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled).toBe(true);
    }
    await fireEvent.keyDown(urlInput, { key: 'Enter' });
    expect(onAdd).not.toHaveBeenCalled();
  });
});
