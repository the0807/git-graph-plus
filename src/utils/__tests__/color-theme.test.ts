import { describe, it, expect } from 'vitest';
import { join, resolve } from 'path';
import { findColorTheme, findShownTheme, loadColorTheme, activeColorThemeId, themeMatchesKind } from '../color-theme';

const ext = (root: string, themes: unknown[]) => ({ extensionPath: root, packageJSON: { contributes: { themes } } });

describe('findColorTheme', () => {
  const exts = [
    ext('/b', [{ id: 'Dark Modern', label: '%darkModern%', uiTheme: 'vs-dark', path: './themes/dark_modern.json' }]),
    ext('/u', [{ label: 'Dark Charcoal Theme', uiTheme: 'vs-dark', path: './charcoal.json' }]),
    ext('/l', [{ id: 'Quiet', label: 'Quiet Light', uiTheme: 'vs', path: './q.json' }]),
  ];

  it('matches workbench.colorTheme by id, then by label', () => {
    expect(findColorTheme('Dark Modern', exts)).toEqual({ manifest: join('/b', 'themes', 'dark_modern.json'), type: 'dark', highContrast: false });
    expect(findColorTheme('Dark Charcoal Theme', exts)).toEqual({ manifest: join('/u', 'charcoal.json'), type: 'dark', highContrast: false });
  });

  it('accepts legacy "Default ..." setting values for built-in themes', () => {
    expect(findColorTheme('Default Dark Modern', exts)!.manifest).toBe(join('/b', 'themes', 'dark_modern.json'));
  });

  it('maps uiTheme to light/dark and returns null when not found', () => {
    expect(findColorTheme('Quiet', exts)!.type).toBe('light');
    expect(findColorTheme('Nope', exts)).toBeNull();
    expect(findColorTheme(undefined, exts)).toBeNull();
  });
});

describe('loadColorTheme', () => {
  const files: Record<string, string> = {
    [resolve('/t/child.json')]: `{
      // comments are allowed in VS Code theme files
      "name": "Child",
      "include": "./base.json",
      "colors": { "editor.foreground": "#ffffff", },
      "tokenColors": [{ "scope": "keyword", "settings": { "foreground": "#ff0000" } }],
    }`,
    [resolve('/t/base.json')]: JSON.stringify({
      colors: { 'editor.foreground': '#000000', 'editor.background': '#111111' },
      tokenColors: [{ scope: 'string', settings: { foreground: '#00ff00' } }],
    }),
    [resolve('/t/tm.json')]: JSON.stringify({ name: 'Tm', tokenColors: './x.tmTheme' }),
    [resolve('/t/split.json')]: JSON.stringify({ name: 'Split', tokenColors: './tokens.json' }),
    [resolve('/t/tokens.json')]: JSON.stringify({ tokenColors: [{ scope: 'comment', settings: { foreground: '#888888' } }] }),
  };
  const read = async (p: string) => { if (!(p in files)) throw new Error('ENOENT'); return files[p]; };

  it('merges included themes, child last, and parses JSONC', async () => {
    const t = (await loadColorTheme(resolve('/t/child.json'), 'dark', read))!;
    expect(t.type).toBe('dark');
    expect(t.colors).toEqual({ 'editor.foreground': '#ffffff', 'editor.background': '#111111' });
    expect(t.tokenColors.map(c => (c as { scope: string }).scope)).toEqual(['string', 'keyword']);
  });

  it('reads tokenColors from a separate JSON file', async () => {
    const t = (await loadColorTheme(resolve('/t/split.json'), 'light', read))!;
    expect(t.tokenColors).toHaveLength(1);
  });

  it('returns null for .tmTheme token colors or unreadable files', async () => {
    expect(await loadColorTheme(resolve('/t/tm.json'), 'dark', read)).toBeNull();
    expect(await loadColorTheme(resolve('/t/missing.json'), 'dark', read)).toBeNull();
  });
});

describe('activeColorThemeId', () => {
  const settings = (over: Record<string, unknown>) => (key: string) => ({
    'workbench.colorTheme': 'Monokai',
    'workbench.preferredDarkColorTheme': 'Dark Modern',
    'workbench.preferredLightColorTheme': 'Light Modern',
    'workbench.preferredHighContrastColorTheme': 'Dark High Contrast',
    'workbench.preferredHighContrastLightColorTheme': 'Light High Contrast',
    ...over,
  } as Record<string, unknown>)[key];

  it('reads workbench.colorTheme without auto-detect', () => {
    expect(activeColorThemeId(settings({}), 'light')).toBe('Monokai');
  });

  it('follows the preferred theme for the shown kind with auto-detect on', () => {
    const read = settings({ 'window.autoDetectColorScheme': true });
    expect(activeColorThemeId(read, 'dark')).toBe('Dark Modern');
    expect(activeColorThemeId(read, 'light')).toBe('Light Modern');
    expect(activeColorThemeId(read, 'highContrast')).toBe('Dark High Contrast');
    expect(activeColorThemeId(read, 'highContrastLight')).toBe('Light High Contrast');
  });

  it('is undefined when the setting is missing', () => {
    expect(activeColorThemeId(settings({ 'workbench.colorTheme': undefined }), 'dark')).toBeUndefined();
  });
});

describe('findShownTheme', () => {
  const exts = [ext('/t', [
    { id: 'Monokai', uiTheme: 'vs-dark', path: 'monokai.json' },
    { id: 'My HC', uiTheme: 'hc-black', path: 'my-hc.json' },
    { id: 'HC', uiTheme: 'hc-black', path: 'hc.json' },
  ])];
  const shown = (kind: Parameters<typeof findShownTheme>[1], colorTheme: string, detect: boolean) => {
    const settings: Record<string, unknown> = {
      'workbench.colorTheme': colorTheme,
      'workbench.preferredHighContrastColorTheme': 'HC',
      'window.autoDetectHighContrast': detect,
    };
    return findShownTheme(key => settings[key], kind, exts)?.manifest ?? null;
  };

  it('is the preferred high-contrast theme when the OS, not the setting, made it high contrast', () => {
    expect(shown('highContrast', 'Monokai', true)).toBe(join('/t', 'hc.json'));
    expect(shown('highContrast', 'My HC', true)).toBe(join('/t', 'my-hc.json')); // picked by hand
    expect(shown('highContrast', 'My HC', false)).toBe(join('/t', 'my-hc.json'));
  });

  it('is the set theme otherwise, unless that is of the other kind', () => {
    expect(shown('dark', 'Monokai', true)).toBe(join('/t', 'monokai.json'));
    expect(shown('light', 'Monokai', true)).toBeNull();
  });
});

describe('themeMatchesKind', () => {
  it('matches light themes to the light kinds and dark themes to the dark ones', () => {
    expect(themeMatchesKind('light', 'light')).toBe(true);
    expect(themeMatchesKind('light', 'highContrastLight')).toBe(true);
    expect(themeMatchesKind('dark', 'dark')).toBe(true);
    expect(themeMatchesKind('dark', 'highContrast')).toBe(true);
    expect(themeMatchesKind('dark', 'light')).toBe(false);
    expect(themeMatchesKind('light', 'dark')).toBe(false);
  });
});
