import { describe, it, expect } from 'vitest';
import { resolveFileIcon, resolveFolderIcon, type FileIconTheme } from '../fileIcons';

function theme(over: Partial<FileIconTheme> = {}): FileIconTheme {
  return {
    iconUris: {
      file: 'u/file.svg', folder: 'u/folder.svg', 'folder-open': 'u/folder-open.svg',
      ts: 'u/ts.svg', test: 'u/test.svg', git: 'u/git.svg', pkg: 'u/pkg.svg',
      md: 'u/md.svg', src: 'u/src.svg', 'src-open': 'u/src-open.svg', toml: 'u/toml.svg',
      'toml-light': 'u/toml-light.svg', strings: 'u/strings.svg',
    },
    file: 'file', folder: 'folder', folderExpanded: 'folder-open',
    fileExtensions: { ts: 'ts', 'test.ts': 'test', gitignore: 'git', toml: 'toml' },
    fileNames: { 'package.json': 'pkg', 'src/bashly-strings.yaml': 'strings' },
    folderNames: { src: 'src' },
    folderNamesExpanded: { src: 'src-open' },
    languageIds: { markdown: 'md' },
    light: { fileExtensions: { toml: 'toml-light' } },
    languageByFileName: {},
    languageByExtension: { md: 'markdown', markdown: 'markdown' },
    ...over,
  };
}

describe('resolveFileIcon', () => {
  it('prefers an exact file name over the extension', () => {
    expect(resolveFileIcon(theme(), 'pkg/package.json', 'dark')).toBe('u/pkg.svg');
  });

  it('gives a file named after an Object member the default icon', () => {
    expect(resolveFileIcon(theme(), 'src/constructor', 'dark')).toBe('u/file.svg');
    expect(resolveFileIcon(theme(), 'a.toString', 'dark')).toBe('u/file.svg');
  });

  it('matches file names case-insensitively', () => {
    expect(resolveFileIcon(theme(), 'Package.JSON', 'dark')).toBe('u/pkg.svg');
  });

  it('matches a "parent/name" file name entry', () => {
    expect(resolveFileIcon(theme(), 'app/src/bashly-strings.yaml', 'dark')).toBe('u/strings.svg');
  });

  it('tries the longest dotted suffix first', () => {
    expect(resolveFileIcon(theme(), 'src/a.test.ts', 'dark')).toBe('u/test.svg');
    expect(resolveFileIcon(theme(), 'src/a.ts', 'dark')).toBe('u/ts.svg');
  });

  it('treats a dotfile name as its extension', () => {
    expect(resolveFileIcon(theme(), '.gitignore', 'dark')).toBe('u/git.svg');
  });

  it('falls back to the language id, then the default file icon', () => {
    expect(resolveFileIcon(theme(), 'docs/README.md', 'dark')).toBe('u/md.svg');
    expect(resolveFileIcon(theme(), 'notes.unknownext', 'dark')).toBe('u/file.svg');
  });

  it('uses light overrides only for light color themes', () => {
    expect(resolveFileIcon(theme(), 'Cargo.toml', 'light')).toBe('u/toml-light.svg');
    expect(resolveFileIcon(theme(), 'Cargo.toml', 'dark')).toBe('u/toml.svg');
  });

  it('returns null when the matched definition has no icon', () => {
    expect(resolveFileIcon(theme({ iconUris: {} }), 'a.ts', 'dark')).toBeNull();
  });
});

describe('resolveFolderIcon', () => {
  it('uses folder name entries, collapsed and expanded', () => {
    expect(resolveFolderIcon(theme(), 'app/src', false, 'dark')).toBe('u/src.svg');
    expect(resolveFolderIcon(theme(), 'app/src', true, 'dark')).toBe('u/src-open.svg');
  });

  it('falls back to the default folder icons', () => {
    expect(resolveFolderIcon(theme(), 'lib', false, 'dark')).toBe('u/folder.svg');
    expect(resolveFolderIcon(theme(), 'lib', true, 'dark')).toBe('u/folder-open.svg');
  });
});
