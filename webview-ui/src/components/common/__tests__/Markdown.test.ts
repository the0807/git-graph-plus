import { describe, it, expect, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/svelte';
import Markdown from '../Markdown.svelte';
import { lexMarkdown } from '../../../lib/markdown';
import { commitLinkRulesStore } from '../../../lib/stores/commit-link-rules.svelte';

beforeEach(() => {
  commitLinkRulesStore.set([]);
  globalThis.__postedMessages = [];
});

describe('Markdown', () => {
  it('renders a heading', () => {
    const { container } = render(Markdown, { props: { text: '# Title' } });
    const h1 = container.querySelector('h1');
    expect(h1?.textContent).toBe('Title');
  });

  it('renders bold, italic and strikethrough', () => {
    const { container } = render(Markdown, { props: { text: '**b** *i* ~~s~~' } });
    expect(container.querySelector('strong')?.textContent).toBe('b');
    expect(container.querySelector('em')?.textContent).toBe('i');
    expect(container.querySelector('del')?.textContent).toBe('s');
  });

  it('aligns table columns as their delimiter row says', () => {
    const { container } = render(Markdown, { props: { text: '| a | b | c |\n|---|:-:|--:|\n| 1 | 2 | 3 |' } });
    const aligns = (tag: string) => [...container.querySelectorAll<HTMLElement>(tag)].map(c => c.style.textAlign);
    expect(aligns('th')).toEqual(['', 'center', 'right']);
    expect(aligns('td')).toEqual(['', 'center', 'right']);
  });

  it('renders inline and fenced code', () => {
    const { container } = render(Markdown, { props: { text: 'use `x`\n\n```\ncode\n```' } });
    expect(container.querySelector('code')?.textContent).toBe('x');
    expect(container.querySelector('pre code')?.textContent).toContain('code');
  });

  it('colors a code block that names its language, and shows its markup as text', async () => {
    const { container, rerender } = render(Markdown, { props: { text: '```ts\nconst a = "<b>";\n\nlet c;\n```' } });
    const code = () => container.querySelector('pre code')!;
    expect(code().textContent).toBe('const a = "<b>";\n\nlet c;');
    await waitFor(() => expect(code().querySelector('span[style*="color"]')).not.toBeNull(), { timeout: 10_000 });
    expect(code().textContent).toBe('const a = "<b>";\n\nlet c;');
    expect(code().querySelector('b')).toBeNull();
    await rerender({ text: '```nothing\nplain\n```' });
    expect(code().innerHTML.replace(/<!--.*?-->/g, '')).toBe('plain');
  });

  it('keeps the stars of a path, and bold and italic beside a slash', () => {
    const paths = ['src/**/lib/**', '**/lib/**', 'src/*/lib/*', 'src/*.ts and lib/*.js', 'a/**, b/**'];
    for (const text of paths) {
      const { container } = render(Markdown, { props: { text } });
      expect(container.textContent, text).toBe(text);
    }
    const { container } = render(Markdown, { props: { text: 'either/**or** **src/lib/** a/*b* https://x.dev/a' } });
    expect([...container.querySelectorAll('strong, em')].map(el => el.textContent)).toEqual(['or', 'src/lib/', 'b']);
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://x.dev/a');
  });

  it('renders markup characters in inline code instead of visible HTML entities', () => {
    const snippet = '<if test="onlyHasVideo==true">';
    const { container } = render(Markdown, { props: { text: `- \`${snippet}\`` } });

    expect(container.querySelector('.md-codespan')?.textContent).toBe(snippet);
    expect(container.querySelector('if')).toBeNull();
  });

  it('leaves entities in inline code as written', () => {
    const { container } = render(Markdown, {
      props: { text: '`&lt;script&gt;alert(1)&lt;/script&gt;`' },
    });

    expect(container.querySelector('.md-codespan')?.textContent)
      .toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(container.querySelector('script')).toBeNull();
  });

  it('renders quotes in Markdown text instead of visible HTML entities', () => {
    const { container } = render(Markdown, {
      props: { text: '- getEnumByCode("250")' },
    });

    expect(container.querySelector('.md-li')?.textContent?.trim()).toBe('getEnumByCode("250")');
  });

  it('decodes entities in text exactly once', () => {
    const { container } = render(Markdown, {
      props: { text: '- &amp;lt;script&amp;gt;' },
    });

    expect(container.querySelector('.md-li')?.textContent?.trim()).toBe('&lt;script&gt;');
    expect(container.querySelector('script')).toBeNull();
  });

  it('renders escaped markup characters as inert text', () => {
    const { container } = render(Markdown, { props: { text: '- \\<tag\\>' } });

    expect(container.querySelector('.md-li')?.textContent?.trim()).toBe('<tag>');
    expect(container.querySelector('tag')).toBeNull();
  });

  it('renders one checkbox for each task, in a loose list too', () => {
    for (const text of ['- [x] a\n- [ ] b', '- [x] a\n\n- [ ] b']) {
      const { container } = render(Markdown, { props: { text } });
      expect([...container.querySelectorAll('input')].map(i => i.checked), text).toEqual([true, false]);
      expect([...container.querySelectorAll('.md-task')].map(li => li.textContent?.trim())).toEqual(['a', 'b']);
    }
  });

  it('is quick with many marks that nothing closes', () => {
    const start = performance.now();
    lexMarkdown('a **b '.repeat(8000));
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('renders nested unordered lists', () => {
    const { container } = render(Markdown, { props: { text: '- a\n  - b' } });
    const outer = container.querySelector('ul');
    expect(outer?.querySelector('ul')).not.toBeNull();
    expect(container.textContent).toContain('a');
    expect(container.textContent).toContain('b');
  });

  it('renders a blockquote', () => {
    const { container } = render(Markdown, { props: { text: '> quoted' } });
    expect(container.querySelector('blockquote')?.textContent).toContain('quoted');
  });

  it('preserves single line breaks (breaks: true)', () => {
    const { container } = render(Markdown, { props: { text: 'line1\nline2' } });
    expect(container.querySelector('br')).not.toBeNull();
  });

  it('routes markdown link clicks through openExternalUrl', () => {
    const { container } = render(Markdown, { props: { text: '[gh](https://example.com)' } });
    const link = container.querySelector('a') as HTMLAnchorElement;
    expect(link.textContent).toBe('gh');
    const evt = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(evt);
    expect(evt.defaultPrevented).toBe(true);
    expect(globalThis.__postedMessages).toContainEqual({
      data: { type: 'openExternalUrl', payload: { url: 'https://example.com' } },
    });
  });

  it('renders quotes in markdown link labels without changing the href', () => {
    const { container } = render(Markdown, {
      props: { text: '[getEnumByCode("250")](https://example.com)' },
    });
    const link = container.querySelector('a') as HTMLAnchorElement;

    expect(link.textContent).toBe('getEnumByCode("250")');
    expect(link.getAttribute('href')).toBe('https://example.com');
  });

  it('opens the real URL for an angle-bracket autolink containing &', () => {
    const { container } = render(Markdown, { props: { text: '<https://example.com/?a=1&b=2>' } });
    const link = container.querySelector('a') as HTMLAnchorElement;

    expect(link.textContent).toBe('https://example.com/?a=1&b=2');
    expect(link.getAttribute('href')).toBe('https://example.com/?a=1&b=2');
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(globalThis.__postedMessages).toContainEqual({
      data: { type: 'openExternalUrl', payload: { url: 'https://example.com/?a=1&b=2' } },
    });
  });

  it('keeps a literal entity in a regular markdown link URL untouched', () => {
    const { container } = render(Markdown, { props: { text: '[x](https://example.com/?q=&amp;)' } });
    const link = container.querySelector('a') as HTMLAnchorElement;

    expect(link.getAttribute('href')).toBe('https://example.com/?q=&amp;');
  });

  it('renders an image as a link (CSP blocks external images)', () => {
    const { container } = render(Markdown, { props: { text: '![alt "x"](https://example.com/x.png)' } });
    const link = container.querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('https://example.com/x.png');
    expect(link.textContent).toBe('alt "x"');
    expect(container.querySelector('img')).toBeNull();
  });

  it('escapes raw HTML instead of executing it', () => {
    const { container } = render(Markdown, { props: { text: '<img src=x onerror=alert(1)>' } });
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img');
  });

  it('does not forward non-http(s) link schemes to openExternalUrl', () => {
    const { container } = render(Markdown, { props: { text: '[x](javascript:alert(1))' } });
    const link = container.querySelector('a') as HTMLAnchorElement;
    const evt = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(evt);
    expect(evt.defaultPrevented).toBe(true);
    expect(globalThis.__postedMessages).toEqual([]);
  });

  it('autolinks issue references via linkify in plain text', () => {
    commitLinkRulesStore.set([{ pattern: '#(\\d+)', url: 'https://gh/issues/$1' }]);
    const { container } = render(Markdown, { props: { text: 'fix #12' } });
    const link = container.querySelector('a.commit-link') as HTMLAnchorElement;
    expect(link?.getAttribute('href')).toBe('https://gh/issues/12');
  });
});
