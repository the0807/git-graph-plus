import { describe, it, expect } from 'vitest';
import { parseInlineMarkdown } from '../inline-markdown';

describe('parseInlineMarkdown', () => {
  it('returns plain text unchanged as a single text node', () => {
    expect(parseInlineMarkdown('fix: handle empty repo (#12)')).toEqual([
      { type: 'text', text: 'fix: handle empty repo (#12)' },
    ]);
  });

  it('returns an empty list for an empty subject', () => {
    expect(parseInlineMarkdown('')).toEqual([]);
  });

  it('renders inline code, bold, italic and strikethrough', () => {
    expect(parseInlineMarkdown('use `foo()` **now** _maybe_ ~~never~~')).toEqual([
      { type: 'text', text: 'use ' },
      { type: 'code', text: 'foo()' },
      { type: 'text', text: ' ' },
      { type: 'strong', children: [{ type: 'text', text: 'now' }] },
      { type: 'text', text: ' ' },
      { type: 'em', children: [{ type: 'text', text: 'maybe' }] },
      { type: 'text', text: ' ' },
      { type: 'del', children: [{ type: 'text', text: 'never' }] },
    ]);
  });

  it('nests emphasis inside bold', () => {
    expect(parseInlineMarkdown('**a _b_**')).toEqual([
      { type: 'strong', children: [
        { type: 'text', text: 'a ' },
        { type: 'em', children: [{ type: 'text', text: 'b' }] },
      ] },
    ]);
  });

  it('keeps HTML-special characters as literal text', () => {
    expect(parseInlineMarkdown('a < b && "c" `x<y>`')).toEqual([
      { type: 'text', text: 'a < b && "c" ' },
      { type: 'code', text: 'x<y>' },
    ]);
  });

  it('renders Markdown links with their label', () => {
    expect(parseInlineMarkdown('see [**the** docs](https://x.dev/a?b=1&c=2)')).toEqual([
      { type: 'text', text: 'see ' },
      { type: 'link', href: 'https://x.dev/a?b=1&c=2', children: [
        { type: 'strong', children: [{ type: 'text', text: 'the' }] },
        { type: 'text', text: ' docs' },
      ] },
    ]);
  });

  it('renders angle-bracket autolinks with an unescaped href', () => {
    expect(parseInlineMarkdown('<https://x.dev/?a=1&b=2>')).toEqual([
      { type: 'link', href: 'https://x.dev/?a=1&b=2', children: [{ type: 'text', text: 'https://x.dev/?a=1&b=2' }] },
    ]);
  });

  it('renders bare URLs as links without touching underscores', () => {
    expect(parseInlineMarkdown('see https://x.dev/a_b_c for snake_case_name')).toEqual([
      { type: 'text', text: 'see ' },
      { type: 'link', href: 'https://x.dev/a_b_c', children: [{ type: 'text', text: 'https://x.dev/a_b_c' }] },
      { type: 'text', text: ' for snake_case_name' },
    ]);
  });

  it('keeps only the label of non-http(s) links', () => {
    expect(parseInlineMarkdown('[click](javascript:alert(1)) and [file](./a.md)')).toEqual([
      { type: 'text', text: 'click and file' },
    ]);
  });

  it('turns images into a link labelled with their alt text', () => {
    expect(parseInlineMarkdown('![logo](https://x.dev/l.png) ![local](a.png)')).toEqual([
      { type: 'link', href: 'https://x.dev/l.png', children: [{ type: 'text', text: 'logo' }] },
      { type: 'text', text: ' local' },
    ]);
  });

  it('leaves raw HTML as source text', () => {
    expect(parseInlineMarkdown('a <b>hi</b>')).toEqual([
      { type: 'text', text: 'a <b>hi</b>' },
    ]);
  });

  it('unescapes backslash escapes', () => {
    expect(parseInlineMarkdown('not \\*bold\\*')).toEqual([
      { type: 'text', text: 'not *bold*' },
    ]);
  });
});
