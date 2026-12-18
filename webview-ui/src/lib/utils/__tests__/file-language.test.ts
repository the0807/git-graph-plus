import { describe, it, expect } from 'vitest';
import { extensionCandidates, languageForName } from '../file-language';

describe('extensionCandidates', () => {
  it('lists the dotted suffixes longest first', () => {
    expect(extensionCandidates('a.test.ts')).toEqual(['test.ts', 'ts']);
    expect(extensionCandidates('makefile')).toEqual([]);
    expect(extensionCandidates('trailing.')).toEqual([]);
  });
});

describe('languageForName', () => {
  const maps = { languageByFileName: { dockerfile: 'docker' }, languageByExtension: { 'd.ts': 'dts', ts: 'typescript' } };

  it('prefers the whole name, then the longest known extension', () => {
    expect(languageForName(maps, 'dockerfile')).toBe('docker');
    expect(languageForName(maps, 'x.d.ts')).toBe('dts');
    expect(languageForName(maps, 'x.ts')).toBe('typescript');
    expect(languageForName(maps, 'x.rs')).toBeUndefined();
  });

  it('finds nothing for a name Object has a member of', () => {
    expect(languageForName(maps, 'constructor')).toBeUndefined();
    expect(languageForName(maps, 'a.tostring')).toBeUndefined();
    expect(languageForName(maps, 'a.__proto__')).toBeUndefined();
  });
});
