import { beforeEach, describe, expect, it } from 'vitest';
import { postFromHost, replyToLatest, settle } from '../../__tests__/host-reply';
import { tagClash } from '../../__tests__/tag-clash-fixture';
import type { TagClash } from '../../../../src/git/types';
import { fetchWithTags, openFetchFlow } from '../fetch-flow';
import { branchStore } from '../stores/branches.svelte';
import { modalStore } from '../stores/modals.svelte';
import { uiStore } from '../stores/ui.svelte';

const fetches = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload: Record<string, unknown> }).filter(m => m.type === 'fetch').map(m => m.payload);
const answer = async (clashes: TagClash[] | null) => {
  replyToLatest('getTagClashes', 'tagClashes', { clashes });
  await settle();
};

beforeEach(() => {
  modalStore.closeAll();
  branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
  uiStore.operating = null;
  globalThis.__postedMessages = [];
});

describe('fetching the only remote', () => {
  it('fetches once it knows that no tag differs', async () => {
    openFetchFlow();
    expect(fetches()).toEqual([]);
    expect(uiStore.operating).toBe('fetch');
    await answer([]);
    expect(fetches()[0]).toMatchObject({ remote: 'origin', tagsChecked: true, replaceTags: [] });
  });

  it('fetches also when the tags could not be checked, leaving it to the host to tell', async () => {
    openFetchFlow();
    await answer(null);
    expect(fetches()).toMatchObject([{ tagsChecked: false }]);
  });

  it('asks first about tags that differ, and not again about those kept until one moves', async () => {
    const clash = tagClash('asked', 'origin');
    openFetchFlow();
    await answer([clash]);
    expect([fetches(), uiStore.operating]).toEqual([[], null]);
    expect(modalStore.fetch).toEqual({ show: true, remote: 'origin', clashes: [clash] });
    modalStore.closeFetch();
    fetchWithTags('origin', [clash], []);

    openFetchFlow();
    await answer([clash]);
    expect(modalStore.fetch.show).toBe(false);
    expect(fetches()).toHaveLength(2);

    openFetchFlow();
    await answer([{ ...clash, remotes: [{ ...clash.remotes[0], oid: 'moved' }] }]);
    expect(modalStore.fetch.show).toBe(true);
  });

  it('says which tags the user already knows about, as they were or not', () => {
    fetchWithTags(undefined, null, []);
    fetchWithTags(undefined, [], []);
    expect(fetches().map(f => f.tagsChecked)).toEqual([false, true]);
  });

  it('does not cover a modal opened meanwhile: the tags are kept', async () => {
    openFetchFlow();
    modalStore.openStashSave();
    await answer([tagClash('covered', 'origin')]);
    expect(modalStore.fetch.show).toBe(false);
    expect(fetches()).toMatchObject([{ tagsChecked: false, replaceTags: [] }]);
  });

  it('gives up when the repository is switched', async () => {
    openFetchFlow();
    postFromHost('repoChanged', { what: 'repo' });
    await answer([]);
    expect([fetches(), uiStore.operating]).toEqual([[], null]);
  });
});
