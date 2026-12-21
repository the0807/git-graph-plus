import { describe, it, expect, vi } from 'vitest';
import type { LanguageRegistration } from 'shiki';
import {
  getHighlighter, vscodeLanguageId, ensureFileLanguage, ensureSyntaxTheme, highlightLineSync,
  ensureLanguage, highlightFileLines,
} from '../highlighter';

const maps = {
  languageByFileName: { 'makefile': 'makefile', '.luarc': 'jsonc' },
  languageByExtension: { lua: 'lua', ts: 'typescript', 'd.ts': 'typescript', tsx: 'typescriptreact', zig: 'zig' },
};

// A tiny grammar standing in for one an installed extension contributes.
const zigGrammar = {
  name: 'zig',
  scopeName: 'source.zig',
  patterns: [{ match: '\\bconst\\b', name: 'keyword.zig' }, { include: 'source.zigdoc' }],
  repository: {},
} as LanguageRegistration;
const zigDoc = {
  name: 'source.zigdoc', scopeName: 'source.zigdoc', patterns: [{ match: '//.*', name: 'comment.zig' }], repository: {},
} as LanguageRegistration;

describe('vscodeLanguageId', () => {
  it('matches file names first, then the longest extension', () => {
    expect(vscodeLanguageId('src/Makefile', maps)).toBe('makefile');
    expect(vscodeLanguageId('a/.luarc', maps)).toBe('jsonc');
    expect(vscodeLanguageId('types/x.d.ts', maps)).toBe('typescript');
    expect(vscodeLanguageId('App.TSX', maps)).toBe('typescriptreact');
    expect(vscodeLanguageId('README', maps)).toBeUndefined();
    expect(vscodeLanguageId('x.lua', null)).toBeUndefined();
  });
});

describe('ensureFileLanguage', () => {
  it('loads an extension grammar (with its includes) for languages Shiki lacks', async () => {
    const h = await getHighlighter();
    const request = vi.fn(async () => [zigGrammar, zigDoc]);
    const lang = await ensureFileLanguage(h, 'main.zig', maps, request);
    expect(lang).toBe('vsc-zig');
    expect(request).toHaveBeenCalledWith('zig');
    const html = highlightLineSync(h, 'const x // hi', lang!, 'dark-plus');
    expect(html).toContain('const');
    expect(html.match(/<span style/g)!.length).toBeGreaterThan(1);

    // Cached: a second file of the same language doesn't ask again.
    expect(await ensureFileLanguage(h, 'other.zig', maps, request)).toBe('vsc-zig');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('falls back to the bundled grammar when the extension has none', async () => {
    const h = await getHighlighter();
    const request = vi.fn(async () => null);
    expect(await ensureFileLanguage(h, 'App.tsx', maps, request)).toBe('tsx');
    expect(request).toHaveBeenCalledWith('typescriptreact');
    // No user language maps yet: extension-based detection still works.
    expect(await ensureFileLanguage(h, 'x.py', null, request)).toBe('python');
  });

  it('asks again after a request that got no answer, rather than keeping the miss', async () => {
    const h = await getHighlighter();
    const slowMaps = { languageByFileName: {}, languageByExtension: { zg2: 'zig2' } };
    const request = vi.fn()
      .mockRejectedValueOnce(new Error('timed out'))
      .mockResolvedValueOnce([{ ...zigGrammar, name: 'zig2' }, zigDoc]);
    expect(await ensureFileLanguage(h, 'a.zg2', slowMaps, request)).toBeNull();
    expect(await ensureFileLanguage(h, 'b.zg2', slowMaps, request)).toBe('vsc-zig2');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('returns null when nothing can highlight the file', async () => {
    const h = await getHighlighter();
    expect(await ensureFileLanguage(h, 'notes.unknownext', maps, async () => null)).toBeNull();
  });
});

describe('ensureSyntaxTheme', () => {
  it('uses Dark+/Light+ without a user theme', async () => {
    const h = await getHighlighter();
    expect(await ensureSyntaxTheme(h, null)).toBe('dark-plus');
  });

  it('loads the user theme once and highlights with its token colors', async () => {
    const h = await getHighlighter();
    const theme = {
      name: 'Charcoal', type: 'dark' as const, colors: { 'editor.foreground': '#cccccc' },
      tokenColors: [{ scope: 'keyword', settings: { foreground: '#ff0000' } }],
    };
    const name = await ensureSyntaxTheme(h, theme);
    expect(name).not.toBe('dark-plus');
    expect(await ensureSyntaxTheme(h, theme)).toBe(name);
    const lang = await ensureFileLanguage(h, 'main.zig', maps, async () => [zigGrammar, zigDoc]);
    expect(highlightLineSync(h, 'const', lang!, name).toLowerCase()).toContain('color:#ff0000');
  });

  it('replaces the previous user theme instead of adding one per theme change', async () => {
    const h = await getHighlighter();
    const lang = await ensureFileLanguage(h, 'main.zig', maps, async () => [zigGrammar, zigDoc]);
    const userTheme = (keyword: string) => ({
      name: 'T', type: 'dark' as const, colors: {}, tokenColors: [{ scope: 'keyword', settings: { foreground: keyword } }],
    });
    const first = await ensureSyntaxTheme(h, userTheme('#ff0000'));
    expect(highlightLineSync(h, 'const', lang!, first).toLowerCase()).toContain('color:#ff0000');
    const themesBefore = h.getLoadedThemes().length;

    const second = await ensureSyntaxTheme(h, userTheme('#00ff00'));
    expect(h.getLoadedThemes()).toHaveLength(themesBefore);
    expect(highlightLineSync(h, 'const', lang!, second).toLowerCase()).toContain('color:#00ff00');
  });
});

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

describe('activeShikiTheme', () => {
  it.each([
    ['vscode-light', 'light-plus'],
    ['vscode-high-contrast vscode-high-contrast-light', 'light-plus'],
    ['vscode-high-contrast', 'dark-plus'],
    ['vscode-dark', 'dark-plus'],
  ])('%s uses %s', async (classes, theme) => {
    const { activeShikiTheme } = await import('../highlighter');
    document.body.className = classes;
    try {
      expect(activeShikiTheme()).toBe(theme);
    } finally {
      document.body.className = '';
    }
  });
});

describe('getHighlighter', () => {
  it('tries again after a failed start instead of failing until the webview reloads', async () => {
    vi.resetModules();
    const ready = {};
    vi.doMock('shiki', async orig => ({
      ...(await orig<typeof import('shiki')>()),
      createHighlighterCore: vi.fn().mockRejectedValueOnce(new Error('no wasm')).mockResolvedValue(ready),
    }));
    try {
      const fresh = await import('../highlighter');
      await expect(fresh.getHighlighter()).rejects.toThrow('no wasm');
      expect(await fresh.getHighlighter()).toBe(ready);
    } finally {
      vi.doUnmock('shiki');
      vi.resetModules();
    }
  });
});
