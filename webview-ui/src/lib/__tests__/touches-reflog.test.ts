import { describe, it, expect } from 'vitest';
import { touchesReflog } from '../touches-reflog';

describe('touchesReflog', () => {
  it('is false for what writes no reflog entry', () => {
    for (const op of ['copied', 'createTag', 'pushTag', 'setUserDetails', 'lfsLock'] as const) {
      expect(touchesReflog(op)).toBe(false);
    }
  });

  it('is true for what moves HEAD or a branch', () => {
    for (const op of ['checkout', 'merge', 'reset', 'fetch', 'stashSave', 'createBranch'] as const) {
      expect(touchesReflog(op)).toBe(true);
    }
  });
});
