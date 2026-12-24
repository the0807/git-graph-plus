import { describe, it, expect } from 'vitest';
import type { LanguageRegistration } from 'shiki';
import { getHighlighter } from '../highlighter';
import { ensureLanguage } from '../highlighter-languages';
import { ensureSyntaxTheme } from '../highlighter-theme';
import { highlightFileLines, highlightLineSync } from '../highlight-tokens';

describe('font styles', () => {
  it('applies the bold, italic, underline and strikethrough of the theme, also combined', async () => {
    const h = await getHighlighter();
    await h.loadLanguage({
      name: 'styled', scopeName: 'source.styled', repository: {},
      patterns: ['bold', 'italic', 'both', 'plain'].map(w => ({ match: `\\b${w}\\b`, name: `x.${w}` })),
    } as LanguageRegistration);
    const theme = await ensureSyntaxTheme(h, {
      name: 'styles', type: 'dark', colors: { 'editor.foreground': '#ffffff' },
      tokenColors: [
        { scope: 'x.bold', settings: { fontStyle: 'bold', foreground: '#111111' } },
        { scope: 'x.italic', settings: { fontStyle: 'italic' } },
        { scope: 'x.both', settings: { fontStyle: 'underline strikethrough' } },
      ],
    });
    const html = highlightLineSync(h, 'bold italic both plain', 'styled', theme);
    expect(html).toContain('<span style="color:#111111;font-weight:bold">bold</span>');
    expect(html).toContain('font-style:italic">italic</span>');
    expect(html).toContain('text-decoration:underline line-through">both</span>');
    expect(html).toMatch(/<span style="color:#ffffff"> ?plain<\/span>$/i);
  });
});

describe('highlightFileLines', () => {
  // A block comment spanning a chunk boundary (line 100): its tail must still
  // colour as a comment, which needs the grammar state carried across chunks.
  const source = [
    ...Array.from({ length: 98 }, (_, i) => `const v${i} = ${i};`),
    '/* a comment',
    'that spans',
    'the chunk boundary */',
    'const after = 1;',
    '',
  ].join('\n');

  it('matches a single pass over the whole file, across chunks', async () => {
    const h = await getHighlighter();
    await ensureLanguage(h, 'typescript');
    const wanted = new Set([1, 99, 100, 101, 102]);
    const got = await highlightFileLines(h, source, 'typescript', 'dark-plus', wanted, () => false);
    const whole = h.codeToTokens(source, { lang: 'typescript', theme: 'dark-plus' }).tokens;
    const expected = (n: number) =>
      whole[n - 1].map((t) => (t.color ? `<span style="color:${t.color}">${t.content}</span>` : t.content)).join('');
    expect([...got!.keys()].sort((a, b) => a - b)).toEqual([1, 99, 100, 101, 102]);
    for (const n of wanted) expect(got!.get(n)).toBe(expected(n));
    expect(got!.get(101)).toBe(expected(99).replace('/* a comment', 'the chunk boundary */'));
  });

  it('keeps colouring Markdown after an HTML block, which ends at an empty line', async () => {
    const h = await getHighlighter();
    // As the editor's grammars do: HTML inside Markdown is known.
    await h.loadLanguage(import('shiki/langs/html-derivative.mjs'));
    await ensureLanguage(h, 'markdown');
    const text = '<p>\n  <img src="a.png" />\n</p>\n\n### Title\n';
    const got = await highlightFileLines(h, text, 'markdown', 'dark-plus', new Set([4, 5]), () => false);
    expect(got!.get(4)).toBe('');
    expect(got!.get(5)).toContain('color:#569CD6');
  });

  it('numbers lines at LF only, as git does: a lone CR stays in its line', async () => {
    const h = await getHighlighter();
    const plain = await highlightFileLines(h, 'a\rb\r\nc\n', 'not-loaded', 'dark-plus', new Set([1, 2, 3]), () => false);
    expect(plain).toEqual(new Map([[1, 'a\rb'], [2, 'c']]));
  });

  it('returns plain text without a loaded grammar, and null once cancelled', async () => {
    const h = await getHighlighter();
    const plain = await highlightFileLines(h, 'a < b\nc', 'not-loaded', 'dark-plus', new Set([1, 2]), () => false);
    expect(plain).toEqual(new Map([[1, 'a &lt; b'], [2, 'c']]));
    await ensureLanguage(h, 'typescript');
    expect(await highlightFileLines(h, source, 'typescript', 'dark-plus', new Set([102]), () => true)).toBeNull();
  });
});
