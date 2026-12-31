import { afterEach, describe, it, expect, vi } from 'vitest';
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

describe('on a busy machine', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  /** Each look at the clock finds 200 ms gone: past Shiki's limit in no time. */
  const slowClock = () => {
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 200));
  };

  it('colours a line to its end', async () => {
    const h = await getHighlighter();
    await ensureLanguage(h, 'typescript');
    const file = () => highlightFileLines(h, 'const v0 = 0;\nconst a = 1;\n', 'typescript', 'dark-plus', new Set([1, 2]), () => false);
    const line = () => highlightLineSync(h, 'const v0 = 0;', 'typescript', 'dark-plus');
    const wanted = [await file(), line()];
    slowClock();
    expect([await file(), line()]).toEqual(wanted);
  });

  it('gives up on a very long line, rather than freeze', async () => {
    const h = await getHighlighter();
    await ensureLanguage(h, 'typescript');
    slowClock();
    const html = highlightLineSync(h, 'const a = 1;'.repeat(300), 'typescript', 'dark-plus');
    expect(html.match(/<span/g)!.length).toBeLessThan(10);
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
    const whole = h.codeToTokens(source, { lang: 'typescript', theme: 'dark-plus', tokenizeTimeLimit: 0 }).tokens;
    const expected = (n: number) =>
      whole[n - 1].map((t) => (t.color ? `<span style="color:${t.color}">${t.content}</span>` : t.content)).join('');
    expect([...got!.keys()].sort((a, b) => a - b)).toEqual([1, 99, 100, 101, 102]);
    for (const n of wanted) expect(got!.get(n)).toBe(expected(n));
    expect(got!.get(101)).toBe(expected(99).replace('/* a comment', 'the chunk boundary */'));
  });

  it('hands over each line once as it goes, and all of them in the end', async () => {
    const h = await getHighlighter();
    await ensureLanguage(h, 'typescript');
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 60));
    const slices: number[][] = [];
    const all = await highlightFileLines(h, source, 'typescript', 'dark-plus', new Set([1, 2, 30, 50, 99]), () => false,
      { onSlice: lines => { slices.push([...lines.keys()]); } });
    // By 20 lines; the last ones are in the result only.
    expect(slices).toEqual([[1, 2], [30], [50], []]);
    expect([...all!.keys()]).toEqual([1, 2, 30, 50, 99]);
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
