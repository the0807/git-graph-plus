import { resolveFileIcon, resolveFolderIcon, type ColorThemeKind, type FileIconTheme } from '../utils/fileIcons';

// File icon theme sent by the extension (issue #60). $state.raw: the theme is
// a large, read-only lookup table - deep proxying it would be pure overhead.
class FileIconStore {
  theme = $state.raw<FileIconTheme | null>(null);
  kind = $state<ColorThemeKind>('dark');

  set(theme: FileIconTheme | null, kind: ColorThemeKind): void {
    this.theme = theme;
    this.kind = kind;
  }

  fileIcon(path: string): string | null {
    return this.theme ? resolveFileIcon(this.theme, path, this.kind) : null;
  }

  folderIcon(path: string, expanded: boolean): string | null {
    return this.theme ? resolveFolderIcon(this.theme, path, expanded, this.kind) : null;
  }
}

export const fileIconStore = new FileIconStore();
