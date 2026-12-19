import { describe, it, expect } from 'vitest';
import { formatShare } from '../share';

describe('formatShare', () => {
  it('rounds to a whole percentage', () => {
    expect(formatShare(22, 51)).toBe('43%');
    expect(formatShare(1, 100)).toBe('1%');
  });

  it('does not round a small share down to nothing, or a large one up to all', () => {
    expect(formatShare(1, 1160)).toBe('<1%');
    expect(formatShare(1159, 1160)).toBe('>99%');
  });

  it('keeps 0% and 100% for none and all', () => {
    expect(formatShare(0, 10)).toBe('0%');
    expect(formatShare(0, 0)).toBe('0%');
    expect(formatShare(10, 10)).toBe('100%');
  });
});
