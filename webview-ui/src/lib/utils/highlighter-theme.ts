import type { HighlighterCore } from 'shiki';
import type { SyntaxTheme } from '../../../../src/utils/theme-types';

/** Theme that matches the current VS Code color theme, so highlighted tokens
 *  sit correctly on the diff background (dark-plus on dark, light-plus on light).
 *  VS Code gives a high-contrast light theme its own class, not `vscode-light`. */
export function activeShikiTheme(): 'dark-plus' | 'light-plus' {
  const classes = typeof document === 'undefined' ? null : document.body.classList;
  return classes?.contains('vscode-light') || classes?.contains('vscode-high-contrast-light')
    ? 'light-plus'
    : 'dark-plus';
}

// Shiki cannot unload a theme, so every user theme is loaded under this one
// name, replacing the last: a new name per theme change would keep each old
// theme in memory for the life of the webview.
const USER_THEME = 'vsc-user-theme';
let loadedUserTheme: { theme: SyntaxTheme; name: Promise<string | null> } | null = null;

/**
 * Load the user's color theme into Shiki and return its name; Dark+/Light+
 * (matching the editor's light/dark kind) without one or if it fails to load.
 */
export async function ensureSyntaxTheme(h: HighlighterCore, theme: SyntaxTheme | null): Promise<string> {
  if (!theme) return activeShikiTheme();
  if (loadedUserTheme?.theme !== theme) {
    const name = h.loadTheme({ name: USER_THEME, type: theme.type, colors: theme.colors, tokenColors: theme.tokenColors } as never)
      .then(() => {
        // Shiki skips re-applying a theme whose name it applied last, which
        // would keep the replaced theme's colors: switch away so the next
        // highlight applies the new one.
        h.setTheme(activeShikiTheme());
        return USER_THEME;
      })
      .catch(() => null);
    loadedUserTheme = { theme, name };
  }
  return (await loadedUserTheme.name) ?? activeShikiTheme();
}
