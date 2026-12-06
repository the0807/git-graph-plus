import { describe, it, expect, beforeEach } from 'vitest';
import { setAbbrevLength, shortHash } from '../hash-abbrev.svelte';
import { shortenRef } from '../git-ref';
import { commitStore } from '../../stores/commits.svelte';
import type { Commit, CommitGraphData } from '../../types';

const FULL = '0123456789abcdef0123456789abcdef01234567';

function commitWith(abbreviatedHash: string): Commit {
  return { hash: FULL, abbreviatedHash, parents: [], refs: [], subject: '', body: '',
    author: { name: '', email: '', date: '' }, committer: { name: '', email: '', date: '' } } as Commit;
}

describe('hash abbreviation', () => {
  beforeEach(() => setAbbrevLength(7));

  it("defaults to git's 7 characters", () => {
    expect(shortHash(FULL)).toBe('0123456');
    expect(shortenRef(FULL)).toBe('0123456');
  });

  it('ignores an out-of-range length', () => {
    setAbbrevLength(2);
    expect(shortHash(FULL)).toBe('0123456');
  });

  it('follows the shortest %h in the loaded log (core.abbrev / auto length)', () => {
    commitStore.setData({ commits: [commitWith('0123456789a'), commitWith('0123456789')], graph: [] } as unknown as CommitGraphData);
    expect(shortHash(FULL)).toBe('0123456789');
    expect(shortenRef(FULL)).toBe('0123456789');
    expect(shortenRef('feature/login')).toBe('feature/login');
  });
});
