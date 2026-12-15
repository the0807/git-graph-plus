// Theme payloads the panel posts to the webview (issue #60). Both sides import
// these types, so this module must stay free of vscode and Node imports.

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

/** VS Code language ids by file name / extension (from contributes.languages). */
export interface LanguageMaps {
  /** Lowercased file name -> language id. */
  languageByFileName: Record<string, string>;
  /** Lowercased extension without the dot -> language id. */
  languageByExtension: Record<string, string>;
}

export interface FileIconTheme extends IconAssociations, LanguageMaps {
  /** Icon definition id -> webview URI of its image. */
  iconUris: Record<string, string>;
  light?: IconAssociations;
  highContrast?: IconAssociations;
}

export type ColorThemeKind = 'light' | 'dark' | 'highContrast' | 'highContrastLight';

export interface SyntaxTheme {
  name: string;
  type: 'light' | 'dark';
  colors: Record<string, string>;
  tokenColors: unknown[];
}
