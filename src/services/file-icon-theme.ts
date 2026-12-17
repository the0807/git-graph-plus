import * as path from 'path';
import { buildFileIconTheme, buildLanguageMaps, isSvgIconTheme } from '../utils/icon-theme';
import type { FileIconTheme } from '../utils/theme-types';

// Locate the file icon theme for the commit details file list (issue #60): the
// user's active theme when it is image-based, otherwise the bundled Material
// Icon Theme. Inputs are injected (MainPanel passes vscode values) so this has
// no vscode import and is unit-testable.

export interface IconThemeExtension {
  extensionPath: string;
  packageJSON: {
    contributes?: {
      iconThemes?: Array<{ id: string; path: string }>;
      languages?: Array<{ id: string; extensions?: string[]; filenames?: string[] }>;
    };
  };
}

export interface FileIconThemeDeps {
  /** `workbench.iconTheme`; null when the user turned file icons off. */
  iconThemeId: string | null | undefined;
  extensions: readonly IconThemeExtension[];
  /** Root folder of the bundled material-icon-theme package. */
  bundledRoot: string;
  bundledManifest: string;
  readFile: (absPath: string) => Promise<string>;
  /** Absolute icon file path -> webview URI string. */
  toUri: (absPath: string) => string;
}

export interface LoadedFileIconTheme {
  theme: FileIconTheme;
  /** Folder the webview must be allowed to load icons from. */
  resourceRoot: string;
}

async function readTheme(deps: FileIconThemeDeps, manifest: string): Promise<unknown | null> {
  try {
    const doc: unknown = JSON.parse(await deps.readFile(manifest));
    return isSvgIconTheme(doc) ? doc : null;
  } catch {
    return null;
  }
}

type ThemeSource = Pick<FileIconThemeDeps, 'iconThemeId' | 'extensions' | 'bundledRoot'>;

function userThemeLocation(deps: ThemeSource): { manifest: string; root: string } | null {
  if (!deps.iconThemeId) return null;
  for (const ext of deps.extensions) {
    const contrib = ext.packageJSON?.contributes?.iconThemes?.find(t => t.id === deps.iconThemeId);
    if (contrib) return { manifest: path.join(ext.extensionPath, contrib.path), root: ext.extensionPath };
  }
  return null;
}

/** Every folder a theme loaded with these inputs may take its icons from:
 *  known without reading a manifest, so the panel can allow them up front. */
export function fileIconThemeRoots(deps: ThemeSource): string[] {
  const user = userThemeLocation(deps);
  return user ? [user.root, deps.bundledRoot] : [deps.bundledRoot];
}

export async function loadFileIconTheme(deps: FileIconThemeDeps): Promise<LoadedFileIconTheme | null> {
  const candidates = [
    userThemeLocation(deps),
    { manifest: deps.bundledManifest, root: deps.bundledRoot },
  ].filter((c): c is { manifest: string; root: string } => c !== null);

  const languages = buildLanguageMaps(
    deps.extensions.flatMap(e => e.packageJSON?.contributes?.languages ?? []),
  );

  for (const { manifest, root } of candidates) {
    const doc = await readTheme(deps, manifest);
    if (!doc) continue;
    const dir = path.dirname(manifest);
    const theme = buildFileIconTheme(doc, p => deps.toUri(path.resolve(dir, p)), languages);
    return { theme, resourceRoot: root };
  }
  return null;
}
