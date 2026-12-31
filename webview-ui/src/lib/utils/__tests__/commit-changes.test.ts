import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommitChanges } from '../commit-changes.svelte';

const asked = () => globalThis.__postedMessages
  .map(m => m.data as { type: string; payload?: { hash: string } })
  .flatMap(m => m.type === 'getCommitDiff' ? [m.payload!.hash] : []);

describe('CommitChanges', () => {
  beforeEach(() => { vi.useFakeTimers(); globalThis.__postedMessages = []; });
  afterEach(() => { vi.useRealTimers(); });

  it('asks for the first commit at once, and of those a held key passes by only for the last', () => {
    const changes = new CommitChanges(() => undefined);
    changes.load('a');
    expect(asked()).toEqual(['a']);
    for (const hash of ['b', 'c', 'd']) {
      vi.advanceTimersByTime(40);
      changes.load(hash);
    }
    expect(changes.hash).toBe('d');
    vi.advanceTimersByTime(99);
    expect(asked()).toEqual(['a']);
    vi.advanceTimersByTime(1);
    expect(asked()).toEqual(['a', 'd']);
    // One key press after another.
    vi.advanceTimersByTime(150);
    changes.load('e');
    expect(asked()).toEqual(['a', 'd', 'e']);
  });

  it('asks for nothing once nothing is selected or the panel is closed', () => {
    const changes = new CommitChanges(() => undefined);
    changes.load('a');
    changes.load('b');
    changes.load('');
    vi.advanceTimersByTime(1000);
    changes.load('c');
    changes.load('d');
    changes.dispose();
    vi.advanceTimersByTime(1000);
    expect(asked()).toEqual(['a', 'c']);
  });
});
