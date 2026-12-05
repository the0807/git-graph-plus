import { describe, it, expect } from 'vitest';
import { isSvgIconTheme, buildFileIconTheme, buildLanguageMaps } from '../icon-theme';

describe('isSvgIconTheme', () => {
  it('accepts a theme whose definitions all have an iconPath', () => {
    expect(isSvgIconTheme({ iconDefinitions: { a: { iconPath: './a.svg' } } })).toBe(true);
  });

  it('rejects font themes (Seti) and empty or malformed documents', () => {
    expect(isSvgIconTheme({ fonts: [{ id: 'seti' }], iconDefinitions: { a: { fontCharacter: '\\E001' } } })).toBe(false);
    expect(isSvgIconTheme({ iconDefinitions: {} })).toBe(false);
    expect(isSvgIconTheme(null)).toBe(false);
    expect(isSvgIconTheme({ iconDefinitions: { a: { iconPath: './a.svg' }, b: { fontCharacter: 'x' } } })).toBe(false);
  });
});

describe('buildLanguageMaps', () => {
  it('lowercases file names and strips the dot from extensions', () => {
    const maps = buildLanguageMaps([
      { id: 'markdown', extensions: ['.md', '.MARKDOWN'] },
      { id: 'dockerfile', filenames: ['Dockerfile'] },
      { id: 'noext' },
    ]);
    expect(maps.languageByExtension).toEqual({ md: 'markdown', markdown: 'markdown' });
    expect(maps.languageByFileName).toEqual({ dockerfile: 'dockerfile' });
  });

  it('keeps the first contribution for a duplicate key', () => {
    const maps = buildLanguageMaps([
      { id: 'first', extensions: ['.x'] },
      { id: 'second', extensions: ['.x'] },
    ]);
    expect(maps.languageByExtension.x).toBe('first');
  });
});

describe('buildFileIconTheme', () => {
  it('maps icon definitions to URIs and lowercases association keys', () => {
    const doc = {
      iconDefinitions: { ts: { iconPath: './icons/ts.svg' }, file: { iconPath: './icons/file.svg' } },
      file: 'file',
      fileExtensions: { TS: 'ts' },
      fileNames: { 'Package.json': 'ts' },
      light: { fileExtensions: { TS: 'ts' } },
    };
    const theme = buildFileIconTheme(doc, p => `uri:${p}`, { languageByFileName: {}, languageByExtension: {} });
    expect(theme.iconUris).toEqual({ ts: 'uri:./icons/ts.svg', file: 'uri:./icons/file.svg' });
    expect(theme.file).toBe('file');
    expect(theme.fileExtensions).toEqual({ ts: 'ts' });
    expect(theme.fileNames).toEqual({ 'package.json': 'ts' });
    expect(theme.light?.fileExtensions).toEqual({ ts: 'ts' });
  });
});
