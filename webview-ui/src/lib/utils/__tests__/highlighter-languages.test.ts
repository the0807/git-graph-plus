import { describe, it, expect, vi } from 'vitest';
import { getHighlighter } from '../highlighter';
import { ensureFileLanguage, vscodeLanguageId } from '../highlighter-languages';
import { maps, zigDoc, zigGrammar } from './fixtures/grammars';
import { highlightLineSync } from '../highlight-tokens';

describe('vscodeLanguageId', () => {
  it('matches file names first, then the longest extension', () => {
    expect(vscodeLanguageId('src/Makefile', maps)).toBe('makefile');
    expect(vscodeLanguageId('a/.luarc', maps)).toBe('jsonc');
    expect(vscodeLanguageId('types/x.d.ts', maps)).toBe('typescript');
    expect(vscodeLanguageId('App.TSX', maps)).toBe('typescriptreact');
    expect(vscodeLanguageId('README', maps)).toBeUndefined();
    expect(vscodeLanguageId('x.lua', null)).toBeUndefined();
  });
});

describe('ensureFileLanguage', () => {
  it('loads an extension grammar (with its includes) for languages Shiki lacks', async () => {
    const h = await getHighlighter();
    const request = vi.fn(async () => [zigGrammar, zigDoc]);
    const lang = await ensureFileLanguage(h, 'main.zig', maps, request);
    expect(lang).toBe('vsc-zig');
    expect(request).toHaveBeenCalledWith('zig');
    const html = highlightLineSync(h, 'const x // hi', lang!, 'dark-plus');
    expect(html).toContain('const');
    expect(html.match(/<span style/g)!.length).toBeGreaterThan(1);

    // Cached: a second file of the same language doesn't ask again.
    expect(await ensureFileLanguage(h, 'other.zig', maps, request)).toBe('vsc-zig');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('falls back to the bundled grammar when the extension has none', async () => {
    const h = await getHighlighter();
    const request = vi.fn(async () => null);
    expect(await ensureFileLanguage(h, 'App.tsx', maps, request)).toBe('tsx');
    expect(request).toHaveBeenCalledWith('typescriptreact');
    // No user language maps yet: extension-based detection still works.
    expect(await ensureFileLanguage(h, 'x.py', null, request)).toBe('python');
  });

  it('asks again after a request that got no answer, rather than keeping the miss', async () => {
    const h = await getHighlighter();
    const slowMaps = { languageByFileName: {}, languageByExtension: { zg2: 'zig2' } };
    const request = vi.fn()
      .mockRejectedValueOnce(new Error('timed out'))
      .mockResolvedValueOnce([{ ...zigGrammar, name: 'zig2' }, zigDoc]);
    expect(await ensureFileLanguage(h, 'a.zg2', slowMaps, request)).toBeNull();
    expect(await ensureFileLanguage(h, 'b.zg2', slowMaps, request)).toBe('vsc-zig2');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('returns null when nothing can highlight the file', async () => {
    const h = await getHighlighter();
    expect(await ensureFileLanguage(h, 'notes.unknownext', maps, async () => null)).toBeNull();
  });
});
