import { describe, it, expect } from 'vitest';
import { isFullHash, isHashLike } from '../commit-hash';

const sha1 = '0123456789abcdef0123456789abcdef01234567';
const sha256 = '0123456789abcdef'.repeat(4);

describe('isFullHash', () => {
  it('accepts a full SHA-1 or SHA-256 hash', () => {
    expect(isFullHash(sha1)).toBe(true);
    expect(isFullHash(sha256)).toBe(true);
    expect(isFullHash(sha1.toUpperCase())).toBe(true);
  });

  it('rejects an abbreviated hash and lengths between the two', () => {
    expect(isFullHash('abc1234')).toBe(false);
    expect(isFullHash(sha256.slice(0, 50))).toBe(false);
    expect(isFullHash(`${sha1}g`.slice(1))).toBe(false);
  });
});

describe('isHashLike', () => {
  it('accepts hex strings from the minimum length up to 64', () => {
    expect(isHashLike('abc1234')).toBe(true);
    expect(isHashLike(sha256)).toBe(true);
    expect(isHashLike('abcd', 4)).toBe(true);
  });

  it('rejects short, too long and non-hex values', () => {
    expect(isHashLike('abc123')).toBe(false);
    expect(isHashLike(`${sha256}0`)).toBe(false);
    expect(isHashLike('main123')).toBe(false);
    expect(isHashLike('')).toBe(false);
  });
});
