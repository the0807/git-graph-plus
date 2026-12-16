import { describe, it, expect } from 'vitest';
import { imageDiffSides } from '../image-diff-sides';

describe('imageDiffSides', () => {
  it('reads a commit against its parent', () => {
    expect(imageDiffSides({ kind: 'commit', hash: 'abc' }, 'a.png')).toEqual({
      before: { ref: 'abc~1', path: 'a.png' },
      after: { ref: 'abc', path: 'a.png' },
    });
  });

  it('reads a comparison of two refs from those refs', () => {
    expect(imageDiffSides({ kind: 'compare', ref1: 'r1', ref2: 'r2' }, 'a.png')).toEqual({
      before: { ref: 'r1', path: 'a.png' },
      after: { ref: 'r2', path: 'a.png' },
    });
  });

  it('reads a comparison with the working tree from the ref and the working tree', () => {
    expect(imageDiffSides({ kind: 'compare', ref1: 'r1', ref2: null }, 'a.png')).toEqual({
      before: { ref: 'r1', path: 'a.png' },
      after: { ref: 'working', path: 'a.png' },
    });
  });

  it('reads a renamed file from its old path on the before side', () => {
    expect(imageDiffSides({ kind: 'commit', hash: 'abc' }, 'new.png', 'old.png').before).toEqual({ ref: 'abc~1', path: 'old.png' });
    expect(imageDiffSides({ kind: 'compare', ref1: 'r1', ref2: 'r2' }, 'new.png', 'old.png').before).toEqual({ ref: 'r1', path: 'old.png' });
  });
});
