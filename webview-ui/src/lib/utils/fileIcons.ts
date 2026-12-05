// Resolve file/folder icons from a VS Code file icon theme (issue #60), using
// the same precedence VS Code applies: file name, then dotted extensions from
// longest to shortest, then language id, then the default icon. Names are
// matched lowercased; light/high-contrast overrides win for those themes.

export interface IconAssociations {
  file?: string;
  folder?: string;
  folderExpanded?: string;
  fileExtensions?: Record<string, string>;
  fileNames?: Record<string, string>;
  folderNames?: Record<string, string>;
  folderNamesExpanded?: Record<string, string>;
  languageIds?: Record<string, string>;
}

export interface FileIconTheme extends IconAssociations {
  /** Icon definition id -> webview URI of its image. */
  iconUris: Record<string, string>;
  light?: IconAssociations;
  highContrast?: IconAssociations;
  /** Lowercased file name -> language id (from contributes.languages). */
  languageByFileName: Record<string, string>;
  /** Lowercased extension without the dot -> language id. */
  languageByExtension: Record<string, string>;
}

export type ColorThemeKind = 'light' | 'dark' | 'highContrast' | 'highContrastLight';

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
    const id = map?.[name];
    if (id) return id;
  }
  return undefined;
}

function first(all: IconAssociations[], key: 'file' | 'folder' | 'folderExpanded'): string | undefined {
  for (const a of all) if (a[key]) return a[key];
  return undefined;
}

/** Dotted suffixes of a name, longest first: "a.test.ts" -> ["test.ts", "ts"]. */
function extensionCandidates(name: string): string[] {
  const out: string[] = [];
  for (let i = name.indexOf('.'); i !== -1; i = name.indexOf('.', i + 1)) {
    const ext = name.slice(i + 1);
    if (ext) out.push(ext);
  }
  return out;
}

function languageOf(theme: FileIconTheme, name: string, exts: string[]): string | undefined {
  const byName = theme.languageByFileName[name];
  if (byName) return byName;
  for (const ext of exts) {
    const lang = theme.languageByExtension[ext];
    if (lang) return lang;
  }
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
    const lang = languageOf(theme, name, exts);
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
