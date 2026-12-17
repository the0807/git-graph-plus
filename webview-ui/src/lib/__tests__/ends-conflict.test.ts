import { describe, it, expect } from 'vitest';
import { endsConflict } from '../ends-conflict';

describe('endsConflict', () => {
  it('is true for the operations that end or replace a conflict', () => {
    for (const op of ['continue', 'abort', 'merge', 'rebase', 'reset'] as const) expect(endsConflict(op)).toBe(true);
  });

  it('is false for operations that leave a conflict in place', () => {
    for (const op of ['copied', 'fetch', 'createTag', 'setUserDetails', 'lfsLock'] as const) expect(endsConflict(op)).toBe(false);
  });
});
