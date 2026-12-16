import { describe, it, expect, beforeEach } from 'vitest';
import { showInGraph } from '../show-in-graph';
import { commitStore } from '../stores/commits.svelte';
import { uiStore } from '../stores/ui.svelte';
import type { Commit } from '../types';

const person = { name: 'a', email: 'a@x', date: '' };
const commit = (hash: string): Commit => ({ hash, abbreviatedHash: hash.slice(0, 7), author: person, committer: person, subject: 's', body: '', parents: [], refs: [] });
const posted = () => globalThis.__postedMessages.map(m => m.data);

beforeEach(() => {
  commitStore.setData({ commits: [commit('aaaaaaa1')] });
  uiStore.viewMode = 'log';
  uiStore.selectCommit(null);
});

describe('showInGraph', () => {
  it('switches to the graph, selects a loaded commit and asks the graph to scroll to it', () => {
    const before = uiStore.revealRequest?.nonce ?? 0;
    showInGraph('aaaaaaa1');
    expect(uiStore.viewMode).toBe('graph');
    expect(uiStore.selectedCommitHash).toBe('aaaaaaa1');
    expect(uiStore.revealRequest).toEqual({ hash: 'aaaaaaa1', nonce: before + 1 });
  });

  it('re-scrolls on a repeat of the same commit, and keeps it selected', () => {
    showInGraph('aaaaaaa1');
    const first = uiStore.revealRequest!.nonce;
    showInGraph('aaaaaaa1');
    expect(uiStore.revealRequest!.nonce).toBe(first + 1);
    expect(uiStore.selectedCommitHash).toBe('aaaaaaa1');
  });

  it('fetches a commit outside the loaded window as a pinned slice', () => {
    showInGraph('bbbbbbb2');
    expect(posted()).toContainEqual({ type: 'revealCommitInGraph', payload: { hash: 'bbbbbbb2' } });
  });

  it('unhides a hidden commit first', () => {
    commitStore.setData({ commits: [], hiddenHashes: ['ccccccc3'] });
    showInGraph('ccccccc3');
    expect(posted().map(m => (m as { type: string }).type)).toEqual(['revealHidden']);
  });
});
