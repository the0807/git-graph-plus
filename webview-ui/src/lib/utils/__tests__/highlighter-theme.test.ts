import { describe, it, expect } from 'vitest';
import { getHighlighter } from '../highlighter';
import { ensureFileLanguage } from '../highlighter-languages';
import { activeShikiTheme, ensureSyntaxTheme } from '../highlighter-theme';
import { maps, zigDoc, zigGrammar } from './fixtures/grammars';
import { highlightLineSync } from '../highlight-tokens';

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

describe('activeShikiTheme', () => {
  it.each([
    ['vscode-light', 'light-plus'],
    ['vscode-high-contrast vscode-high-contrast-light', 'light-plus'],
    ['vscode-high-contrast', 'dark-plus'],
    ['vscode-dark', 'dark-plus'],
  ])('%s uses %s', (classes, theme) => {
    document.body.className = classes;
    try {
      expect(activeShikiTheme()).toBe(theme);
    } finally {
      document.body.className = '';
    }
  });
});
