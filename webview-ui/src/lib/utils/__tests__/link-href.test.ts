import { describe, it, expect } from 'vitest';
import type { Tokens } from 'marked';
import { isHttpUrl, markedLinkHref } from '../link-href';

describe('isHttpUrl', () => {
  it('accepts http(s) only', () => {
    expect(isHttpUrl('https://x.dev')).toBe(true);
    expect(isHttpUrl('HTTP://x.dev')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('file:///etc/passwd')).toBe(false);
  });
});

describe('markedLinkHref', () => {
  it('unescapes an autolink href, and leaves a written href alone', () => {
    expect(markedLinkHref({ raw: '<https://x.dev/?a=1&b=2>', href: 'https://x.dev/?a=1&amp;b=2' } as Tokens.Link)).toBe('https://x.dev/?a=1&b=2');
    expect(markedLinkHref({ raw: '[t](https://x.dev/?a=1&amp;b=2)', href: 'https://x.dev/?a=1&amp;b=2' } as Tokens.Link)).toBe('https://x.dev/?a=1&amp;b=2');
  });
});
