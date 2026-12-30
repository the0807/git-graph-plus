import { expect, it, vi } from 'vitest';
import { LineCounts } from '../line-counts';

it('fails as one when both reads of a stash do, with no rejection left unhandled', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  try {
    const counts = new LineCounts(
      { exec: async () => { throw new Error('connection lost'); }, assertSafeRef: () => {}, commitParents: async () => ['a', 'b', 'c'] },
      // Still on its way when the diff fails.
      { stashMatcher: () => new Promise((_, reject) => { setTimeout(() => reject(new Error('connection lost')), 20); }) },
    );
    await expect(counts.commitLines('abc')).rejects.toThrow('connection lost');
    await new Promise(resolve => setTimeout(resolve, 40));
    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off('unhandledRejection', unhandled);
  }
});
