import * as path from 'path';
import { parse as parseJsonc } from 'jsonc-parser';
import type { ColorThemeKind, SyntaxTheme } from './theme-types';

// Read the user's VS Code color theme so the diff view highlights code with the
// same token colors as the editor (issue #60). Pure: no vscode import; the
// caller injects the extension list and a file reader.

type ThemeContribution = { id?: string; label?: string; uiTheme?: string; path: string };
/** vscode.Extension's packageJSON is untyped; we read contributes.themes. */
interface ThemeExtension { extensionPath: string; packageJSON: unknown }

function themeType(uiTheme: string | undefined): 'light' | 'dark' {
  return uiTheme === 'vs' || uiTheme === 'hc-light' ? 'light' : 'dark';
}

const PREFERRED_THEME_SETTING: Record<ColorThemeKind, string> = {
  dark: 'workbench.preferredDarkColorTheme',
  light: 'workbench.preferredLightColorTheme',
  highContrast: 'workbench.preferredHighContrastColorTheme',
  highContrastLight: 'workbench.preferredHighContrastLightColorTheme',
};

/**
 * The id of the theme VS Code shows for `kind`. With
 * `window.autoDetectColorScheme` on, VS Code follows the OS and shows the
 * preferred theme for its scheme, not `workbench.colorTheme`.
 */
export function activeColorThemeId(read: (key: string) => unknown, kind: ColorThemeKind): string | undefined {
  const key = read('window.autoDetectColorScheme') === true ? PREFERRED_THEME_SETTING[kind] : 'workbench.colorTheme';
  const id = read(key);
  return typeof id === 'string' ? id : undefined;
}

/** Whether a theme of `type` is the light/dark side VS Code is showing. */
export function themeMatchesKind(type: 'light' | 'dark', kind: ColorThemeKind): boolean {
  return type === (kind === 'light' || kind === 'highContrastLight' ? 'light' : 'dark');
}

/** A color theme an extension contributes: its file and the kind it is made for. */
interface LocatedTheme { manifest: string; type: 'light' | 'dark'; highContrast: boolean }

/**
 * The theme on screen for `kind`; null when the settings name none of that
 * kind (they can lag a switch). An OS in high contrast makes VS Code show the
 * preferred high-contrast theme whatever `workbench.colorTheme` says
 * (`window.autoDetectHighContrast`). Extensions can't see the OS setting, but
 * then the theme set is not a high-contrast one while the one shown is.
 */
export function findShownTheme(
  read: (key: string) => unknown,
  kind: ColorThemeKind,
  extensions: readonly ThemeExtension[],
): LocatedTheme | null {
  const found = findColorTheme(activeColorThemeId(read, kind), extensions);
  const highContrast = kind === 'highContrast' || kind === 'highContrastLight';
  if (highContrast && !found?.highContrast && read('window.autoDetectHighContrast') === true) {
    const preferred = read(PREFERRED_THEME_SETTING[kind]);
    return typeof preferred === 'string' ? findColorTheme(preferred, extensions) : null;
  }
  return found && themeMatchesKind(found.type, kind) ? found : null;
}

/** Locate `workbench.colorTheme` (matched by contribution id, then label). */
export function findColorTheme(
  themeId: string | undefined,
  extensions: readonly ThemeExtension[],
): LocatedTheme | null {
  if (!themeId) return null;
  // Older settings hold built-in themes as "Default Dark Modern"; their ids are
  // now "Dark Modern".
  const wanted = [themeId, themeId.replace(/^Default /, '')];
  for (const name of wanted) {
    for (const key of ['id', 'label'] as const) {
      for (const ext of extensions) {
        const themes = (ext.packageJSON as { contributes?: { themes?: ThemeContribution[] } } | undefined)?.contributes?.themes;
        const t = Array.isArray(themes) ? themes.find(c => c?.[key] === name && typeof c.path === 'string') : undefined;
        if (t) {
          return {
            manifest: path.join(ext.extensionPath, t.path),
            type: themeType(t.uiTheme),
            highContrast: t.uiTheme === 'hc-black' || t.uiTheme === 'hc-light',
          };
        }
      }
    }
  }
  return null;
}

type ThemeDoc = { name?: string; include?: string; colors?: Record<string, string>; tokenColors?: unknown };

async function readJsonc(file: string, readFile: (p: string) => Promise<string>): Promise<unknown> {
  return parseJsonc(await readFile(file), [], { allowTrailingComma: true });
}

async function readTokenColors(
  value: unknown,
  dir: string,
  readFile: (p: string) => Promise<string>,
): Promise<unknown[] | null> {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  // A path: JSON is supported; a .tmTheme plist is not.
  if (typeof value === 'string' && value.toLowerCase().endsWith('.json')) {
    const doc = await readJsonc(path.resolve(dir, value), readFile) as { tokenColors?: unknown } | unknown[];
    if (Array.isArray(doc)) return doc;
    return Array.isArray(doc?.tokenColors) ? doc.tokenColors : null;
  }
  return null;
}

async function loadMerged(
  file: string,
  readFile: (p: string) => Promise<string>,
  depth: number,
): Promise<{ name?: string; colors: Record<string, string>; tokenColors: unknown[] } | null> {
  if (depth > 10) return null;
  const doc = await readJsonc(file, readFile) as ThemeDoc | undefined;
  if (!doc || typeof doc !== 'object') return null;
  const dir = path.dirname(file);
  const base = doc.include ? await loadMerged(path.resolve(dir, doc.include), readFile, depth + 1) : null;
  if (doc.include && !base) return null;
  const own = await readTokenColors(doc.tokenColors, dir, readFile);
  if (!own) return null;
  return {
    name: doc.name ?? base?.name,
    colors: { ...(base?.colors ?? {}), ...(doc.colors ?? {}) },
    tokenColors: [...(base?.tokenColors ?? []), ...own],
  };
}

/** Load a theme with its `include` chain merged (parent first). Null when any
 *  part is missing or uses an unsupported format, so callers can fall back. */
export async function loadColorTheme(
  manifest: string,
  type: 'light' | 'dark',
  readFile: (p: string) => Promise<string>,
): Promise<SyntaxTheme | null> {
  try {
    const merged = await loadMerged(manifest, readFile, 0);
    if (!merged) return null;
    return { name: merged.name ?? path.basename(manifest), type, colors: merged.colors, tokenColors: merged.tokenColors };
  } catch {
    return null;
  }
}
