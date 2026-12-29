import { describe, expect, it } from 'vitest';
import { isHttpUrl } from '../http-url';

describe('isHttpUrl', () => {
  it('accepts http(s) only', () => {
    expect(isHttpUrl('https://x.dev')).toBe(true);
    expect(isHttpUrl('HTTP://x.dev')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('file:///etc/passwd')).toBe(false);
  });
});
