import { describe, it, expect } from 'vitest';
import { dirtyPayload } from '../dirty-payload';

describe('dirtyPayload', () => {
  it('sends nothing for a clean tree, whatever the choice', () => {
    expect(dirtyPayload('stash', false)).toEqual({});
    expect(dirtyPayload('keep', false)).toEqual({});
  });

  it('carries the choice for a dirty tree', () => {
    expect(dirtyPayload('keep', true)).toEqual({ localChanges: 'keep' });
    expect(dirtyPayload('stash', true)).toEqual({ localChanges: 'stash' });
    expect(dirtyPayload('discard', true)).toEqual({ localChanges: 'discard' });
  });
});
