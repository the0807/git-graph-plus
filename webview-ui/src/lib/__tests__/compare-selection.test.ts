import { describe, it, expect } from 'vitest';
import { compareRequest } from '../compare-selection';

const order = new Map(['d', 'c', 'b', 'a'].map((hash, row) => [hash, row]));

describe('compareRequest', () => {
  it('asks for nothing below two commits', () => {
    expect(compareRequest(['c'], order)).toBeNull();
  });

  it('compares two commits older..newer, whatever order they were picked in', () => {
    expect(compareRequest(['b', 'd'], order)).toEqual({
      key: 'd,b', ref1: 'b', ref2: 'd',
      message: { type: 'compareCommits', payload: { ref1: 'b', ref2: 'd' } },
    });
  });

  it('asks for the union of three or more, from the oldest one\'s parent', () => {
    expect(compareRequest(['a', 'd', 'c'], order)).toEqual({
      key: 'd,c,a', ref1: 'a^', ref2: 'd',
      message: { type: 'getMultiCommitFiles', payload: { hashes: ['d', 'c', 'a'] } },
    });
  });

  it('leaves out a selected commit the graph no longer shows instead of ordering it as the newest', () => {
    expect(compareRequest(['gone', 'b', 'd'], order)).toMatchObject({ ref1: 'b', ref2: 'd' });
    expect(compareRequest(['gone', 'b'], order)).toBeNull();
  });
});
