// Resolve file/folder icons from a VS Code file icon theme (issue #60), using
// the same precedence VS Code applies: file name, then dotted extensions from
// longest to shortest, then language id, then the default icon. Names are
// matched lowercased; light/high-contrast overrides win for those themes.

import { extensionCandidates, languageForName } from './file-language';
import type { ColorThemeKind, FileIconTheme, IconAssociations } from '../../../../src/utils/theme-types';

export type { ColorThemeKind, FileIconTheme };

function layers(theme: FileIconTheme, kind: ColorThemeKind): IconAssociations[] {
  const override = kind === 'light' ? theme.light
    : kind === 'highContrast' || kind === 'highContrastLight' ? theme.highContrast
    : undefined;
  return override ? [override, theme] : [theme];
}

function lookup(
  all: IconAssociations[],
  key: keyof IconAssociations,
  name: string,
): string | undefined {
  for (const a of all) {
    const map = a[key] as Record<string, string> | undefined;
    // Own keys only: a file named `constructor` must not find Object's.
    const id = map && Object.hasOwn(map, name) ? map[name] : undefined;
    if (id) return id;
  }
  return undefined;
}

function first(all: IconAssociations[], key: 'file' | 'folder' | 'folderExpanded'): string | undefined {
  for (const a of all) if (a[key]) return a[key];
  return undefined;
}


export function resolveFileIcon(theme: FileIconTheme, path: string, kind: ColorThemeKind): string | null {
  const all = layers(theme, kind);
  const parts = path.toLowerCase().split('/');
  const name = parts[parts.length - 1];
  const exts = extensionCandidates(name);

  let id = lookup(all, 'fileNames', name);
  if (!id && parts.length >= 2) id = lookup(all, 'fileNames', `${parts[parts.length - 2]}/${name}`);
  for (const ext of exts) {
    if (id) break;
    id = lookup(all, 'fileExtensions', ext);
  }
  if (!id) {
    const lang = languageForName(theme, name);
    if (lang) id = lookup(all, 'languageIds', lang);
  }
  id ??= first(all, 'file');
  return (id && theme.iconUris[id]) || null;
}

export function resolveFolderIcon(
  theme: FileIconTheme,
  path: string,
  expanded: boolean,
  kind: ColorThemeKind,
): string | null {
  const all = layers(theme, kind);
  const name = path.toLowerCase().split('/').pop() ?? '';
  const id = lookup(all, expanded ? 'folderNamesExpanded' : 'folderNames', name)
    ?? first(all, expanded ? 'folderExpanded' : 'folder');
  return (id && theme.iconUris[id]) || null;
}
