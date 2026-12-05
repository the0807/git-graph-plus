// Pure helpers for turning a VS Code file icon theme document into the payload
// the webview resolves file/folder icons from (issue #60). No vscode import so
// it stays unit-testable; finding and reading the theme lives in
// services/file-icon-theme.ts.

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

/** Mirrors webview-ui/src/lib/utils/fileIcons.ts FileIconTheme. */
export interface FileIconTheme extends IconAssociations {
  iconUris: Record<string, string>;
  light?: IconAssociations;
  highContrast?: IconAssociations;
  languageByFileName: Record<string, string>;
  languageByExtension: Record<string, string>;
}

export interface LanguageMaps {
  languageByFileName: Record<string, string>;
  languageByExtension: Record<string, string>;
}

type IconThemeDocument = IconAssociations & {
  iconDefinitions?: Record<string, { iconPath?: string; fontCharacter?: string }>;
  light?: IconAssociations;
  highContrast?: IconAssociations;
};

/** True for image-based themes. Font themes (e.g. Seti) can't be rendered as
 *  <img> in the webview, so callers fall back to the bundled theme. */
export function isSvgIconTheme(doc: unknown): boolean {
  const defs = (doc as IconThemeDocument | null)?.iconDefinitions;
  if (!defs || typeof defs !== 'object') return false;
  const entries = Object.values(defs);
  return entries.length > 0 && entries.every(d => typeof d?.iconPath === 'string' && d.iconPath.length > 0);
}

export function buildLanguageMaps(
  languages: ReadonlyArray<{ id: string; extensions?: string[]; filenames?: string[] }>,
): LanguageMaps {
  const languageByFileName: Record<string, string> = {};
  const languageByExtension: Record<string, string> = {};
  for (const lang of languages) {
    for (const name of lang.filenames ?? []) {
      const key = name.toLowerCase();
      languageByFileName[key] ??= lang.id;
    }
    for (const ext of lang.extensions ?? []) {
      const key = ext.replace(/^\./, '').toLowerCase();
      if (key) languageByExtension[key] ??= lang.id;
    }
  }
  return { languageByFileName, languageByExtension };
}

function lowerKeys(map: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!map) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(map)) out[k.toLowerCase()] ??= v;
  return out;
}

function associations(src: IconAssociations | undefined): IconAssociations | undefined {
  if (!src) return undefined;
  return {
    file: src.file,
    folder: src.folder,
    folderExpanded: src.folderExpanded,
    fileExtensions: lowerKeys(src.fileExtensions),
    fileNames: lowerKeys(src.fileNames),
    folderNames: lowerKeys(src.folderNames),
    folderNamesExpanded: lowerKeys(src.folderNamesExpanded),
    languageIds: src.languageIds,
  };
}

/**
 * @param toUri maps a definition's `iconPath` (relative to the theme JSON) to a
 *   webview URI string.
 */
export function buildFileIconTheme(
  doc: unknown,
  toUri: (iconPath: string) => string,
  languages: LanguageMaps,
): FileIconTheme {
  const d = doc as IconThemeDocument;
  const iconUris: Record<string, string> = {};
  for (const [id, def] of Object.entries(d.iconDefinitions ?? {})) {
    if (def?.iconPath) iconUris[id] = toUri(def.iconPath);
  }
  return {
    ...associations(d),
    iconUris,
    light: associations(d.light),
    highContrast: associations(d.highContrast),
    ...languages,
  };
}
