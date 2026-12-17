import { describe, it, expect } from 'vitest';
import { bisectCulpritHash, bisectCurrentHash, isBisectFinished } from '../bisect-message';

const sha1 = '61541357f2ac844f31b68c27aa92d805b37fad80';
const sha256 = '0123456789abcdef'.repeat(4);

describe('bisect message', () => {
  it('reads the commit under test while bisecting', () => {
    const msg = `Bisecting: 3 revisions left to test after this (roughly 2 steps)\n[${sha1}] subject`;
    expect(isBisectFinished(msg)).toBe(false);
    expect(bisectCurrentHash(msg)).toBe(sha1);
    expect(bisectCulpritHash(msg)).toBeNull();
  });

  it('reads the culprit once finished, quoted term or not, SHA-256 included', () => {
    expect(bisectCulpritHash(`${sha1} is the first bad commit\ncommit ${sha1}`)).toBe(sha1);
    expect(bisectCulpritHash(`${sha256} is the first 'bad' commit\ncommit ${sha256}`)).toBe(sha256);
  });
});
