import type { ComponentProps } from 'svelte';
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { replyToLatest, settle } from '../../../__tests__/host-reply';
import { tagClash } from '../../../__tests__/tag-clash-fixture';
import type { TagClash } from '../../../../../src/git/types';
import FetchModal from '../FetchModal.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

const baseProps = {
  remotes: [{ name: 'origin' }, { name: 'upstream' }],
  initialRemote: 'origin',
  onClose: vi.fn(),
  onFetch: vi.fn(),
};

async function pickRemote(container: HTMLElement, label: string) {
  await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
  const options = [...container.querySelectorAll<HTMLButtonElement>('.color-select-option')];
  await fireEvent.click(options.find(o => o.textContent?.trim() === label)!);
}

const asked = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload: { remote?: string } }).filter(m => m.type === 'getTagClashes').map(m => m.payload.remote);

async function answer(clashes: TagClash[] | null) {
  replyToLatest('getTagClashes', 'tagClashes', { clashes });
  await settle();
}

function mount(props: Partial<ComponentProps<typeof FetchModal>> = {}) {
  const onFetch = vi.fn();
  const { container } = render(FetchModal, { ...baseProps, onFetch, ...props });
  return {
    container, onFetch,
    submit: () => container.querySelector<HTMLButtonElement>('.form-actions button:last-child')!,
    status: () => container.querySelector('.modal-status')!.textContent!.trim(),
    /** "All" first, then one per tag and remote. */
    boxes: () => [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')],
  };
}

describe('FetchModal — remote', () => {
  const fetched = async (label?: string) => {
    const { container, onFetch, submit } = mount();
    if (label) await pickRemote(container, label);
    await answer([]);
    await fireEvent.click(submit());
    return onFetch.mock.calls[0];
  };

  it('is the initial one, or every one when the settings say so', async () => {
    expect(await fetched()).toEqual(['origin', [], []]);
    defaultsStore.current.fetch = { allRemotes: true };
    expect(await fetched()).toEqual([undefined, [], []]);
  });

  it('follows the dropdown, where every remote is a choice too', async () => {
    expect((await fetched('upstream'))[0]).toBe('upstream');
    expect((await fetched('All remotes'))[0]).toBeUndefined();
  });
});

describe('FetchModal — tags that differ', () => {
  it('tells next to the buttons, and looks again for another remote', async () => {
    const { container, status, boxes, onFetch, submit } = mount();
    expect(status()).toBe('Checking tags');
    await answer([tagClash('v1', 'origin'), tagClash('v2', 'origin')]);
    expect(status()).toBe('2 tags differ from the remote');
    await fireEvent.click(boxes()[1]);
    await pickRemote(container, 'All remotes');
    expect([asked(), status(), boxes()]).toEqual([['origin', undefined], 'Checking tags', []]);
    await answer(null);
    expect(status()).toBe("Couldn't check the tags");
    await fireEvent.click(submit());
    expect(onFetch).toHaveBeenCalledWith(undefined, null, []);
  });

  it('keeps the local tags unless picked, and Enter does not overwrite one', async () => {
    const clashes = [tagClash('v1', 'origin'), tagClash('v2', 'origin')];
    const { container, status, boxes, onFetch, submit } = mount();
    await answer(clashes);
    expect(boxes().map(box => box.checked)).toEqual([false, false, false]);
    expect(submit().className).toBe('primary');
    await fireEvent.click(boxes()[2]);
    expect([status(), submit().className, boxes()[0].indeterminate]).toEqual(['Overwrites 1 local tag', 'danger-btn', true]);
    await fireEvent.keyDown(container.querySelector('[role="dialog"]')!, { key: 'Enter' });
    expect(onFetch).not.toHaveBeenCalled();
    await fireEvent.click(submit());
    expect(onFetch).toHaveBeenCalledWith('origin', clashes, [{ name: 'v2', from: 'v2-l', to: 'v2-origin' }]);
  });

  it('takes a tag from one remote only, also when picking all', async () => {
    const { boxes, onFetch, submit } = mount();
    await answer([tagClash('v1', 'origin', 'upstream'), tagClash('v2', 'origin')]);
    await fireEvent.click(boxes()[1]);
    await fireEvent.click(boxes()[2]);
    expect(boxes().map(box => box.checked)).toEqual([false, false, true, false]);
    await fireEvent.click(boxes()[0]);
    await fireEvent.click(submit());
    expect(onFetch.mock.calls[0][2].map((r: { to: string }) => r.to)).toEqual(['v1-upstream', 'v2-origin']);
    await fireEvent.click(boxes()[0]);
    expect(submit().className).toBe('primary');
  });

  it('pressed before the tags are known, fetches once none differs and else shows them', async () => {
    const same = mount();
    await fireEvent.click(same.submit());
    expect([same.submit().disabled, same.onFetch.mock.calls.length]).toEqual([true, 0]);
    await answer([]);
    expect(same.onFetch).toHaveBeenCalledWith('origin', [], []);
    const differ = mount();
    await fireEvent.click(differ.submit());
    await answer([tagClash('v1', 'origin')]);
    expect([differ.submit().disabled, differ.onFetch.mock.calls.length, differ.boxes().length]).toEqual([false, 0, 2]);
  });

  it('of the only remote are shown at once, without a remote to choose', () => {
    defaultsStore.current.fetch = { allRemotes: true };
    const { container, boxes } = mount({ remotes: [{ name: 'origin' }], initialClashes: [tagClash('v1', 'origin')] });
    expect([asked(), boxes().length, container.querySelector('.color-select-btn')]).toEqual([[], 2, null]);
  });
});
