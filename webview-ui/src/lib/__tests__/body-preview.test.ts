import { describe, expect, it } from 'vitest';
import { bodyParts, bodyPreview } from '../body-preview';

const texts = (body: string) => bodyParts(body).map(p => p.text);
const line = (body: string) => bodyPreview(body, false).map(n => ('text' in n ? n.text : '')).join('');

describe('bodyParts', () => {
  it('keeps headings, paragraphs and list items, in their order', () => {
    expect(bodyParts('## Summary ##\r\n\r\nOne line\r\nand its next.\n\n- one\n  goes on\n* [x] two\n2. three\n## Tests\nnone')).toEqual([
      { heading: true, text: 'Summary' },
      ...['One line and its next.', 'one goes on', 'two', 'three'].map(text => ({ heading: false, text })),
      { heading: true, text: 'Tests' },
      { heading: false, text: 'none' },
    ]);
  });

  it('leaves out code blocks, tables, rules, comments and quote marks', () => {
    expect(texts('```sh\n# npm test\n```\nRun it.')).toEqual(['Run it.']);
    expect(texts('| a | b |\n|---|---|\n\n---\n<!-- note -->\n> said so')).toEqual(['said so']);
    expect(texts('Before\n~~~\ncode\n~~~\nafter')).toEqual(['Before', 'after']);
  });

  it('leaves out trailers, but no sentence that only looks like one', () => {
    expect(texts('Co-authored-by: A <a@x.com>\nSigned-off-by: B <b@x.com>')).toEqual([]);
    expect(texts('(cherry picked from commit abc1234)')).toEqual([]);
    expect(texts('Note: this breaks X\nChange-Id: I1')).toEqual(['Note: this breaks X']);
  });

  it('is empty without a body and stops at a length no row can show', () => {
    expect(texts('')).toEqual([]);
    expect(texts('word '.repeat(10_000)).join('').length).toBeLessThanOrEqual(400);
    expect(texts('a line\n\n'.repeat(10_000)).length).toBeLessThan(100);
  });
});

describe('bodyPreview', () => {
  it('runs the parts on in one line', () => {
    expect(line('## Summary\nText.\n\nMore:\n- one\n- two')).toBe('Summary Text. More: one two');
  });

  it('renders inline Markdown and headings, with links as text', () => {
    expect(bodyPreview('# Why\nSee **[the `docs`](https://x.y)**', true)).toEqual([
      { type: 'strong', children: [{ type: 'text', text: 'Why' }] },
      { type: 'text', text: ' ' },
      { type: 'text', text: 'See ' },
      { type: 'strong', children: [{ type: 'text', text: 'the ' }, { type: 'code', text: 'docs' }] },
    ]);
  });

  it('shows the text as written without Markdown', () => {
    expect(bodyPreview('a **b**', false)).toEqual([{ type: 'text', text: 'a **b**' }]);
    expect(bodyPreview('', true)).toEqual([]);
  });
});
