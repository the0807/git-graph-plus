import { describe, it, expect } from 'vitest';
import { decodeContent, resolveFallbackEncoding } from '../text-decoding';

// "한글" in EUC-KR / CP949.
const HANGUL_EUCKR = [0xc7, 0xd1, 0xb1, 0xdb];

describe('resolveFallbackEncoding', () => {
  it('maps VS Code files.encoding ids and aliases to decoder labels', () => {
    expect(resolveFallbackEncoding('euckr')).toBe('euc-kr');
    expect(resolveFallbackEncoding('cp949')).toBe('euc-kr');
    expect(resolveFallbackEncoding('EUC-KR')).toBe('euc-kr');
    expect(resolveFallbackEncoding('shiftjis')).toBe('shift_jis');
    expect(resolveFallbackEncoding('windows1252')).toBe('windows-1252');
    expect(resolveFallbackEncoding('gbk')).toBe('gbk');
    expect(resolveFallbackEncoding('cp950')).toBe('big5');
    expect(resolveFallbackEncoding('iso885915')).toBe('iso-8859-15');
    expect(resolveFallbackEncoding('koi8r')).toBe('koi8-r');
    expect(resolveFallbackEncoding('shift_jis')).toBe('shift_jis');
    expect(resolveFallbackEncoding('windows-1252')).toBe('windows-1252');
    expect(resolveFallbackEncoding('x-mac-roman')).toBe('macintosh');
  });

  it('returns null for UTF-8/UTF-16, blank and unsupported encodings', () => {
    for (const name of ['utf8', 'utf8bom', 'UTF-8', 'utf16le', 'utf16be', '', '  ', 'auto', 'cp437', undefined, null]) {
      expect(resolveFallbackEncoding(name)).toBeNull();
    }
  });
});

describe('decodeContent', () => {
  it('decodes as UTF-8 when there is no fallback, like Buffer#toString', () => {
    const buf = Buffer.from([0x61, 0x0a, ...HANGUL_EUCKR, 0x0a]);
    expect(decodeContent(buf, null)).toBe(buf.toString('utf8'));
  });

  it('keeps valid UTF-8 as UTF-8 even with a fallback (BOM included)', () => {
    const text = '﻿한글\nhello\n';
    expect(decodeContent(Buffer.from(text, 'utf8'), 'euc-kr')).toBe(text);
  });

  it('decodes only the lines that are not valid UTF-8 with the fallback', () => {
    const buf = Buffer.concat([
      Buffer.from('diff --git a/한.txt b/한.txt\n+', 'utf8'),
      Buffer.from(HANGUL_EUCKR),
      Buffer.from('\r\n', 'ascii'),
    ]);
    expect(decodeContent(buf, 'euc-kr')).toBe('diff --git a/한.txt b/한.txt\n+한글\r\n');
  });

  it('preserves line structure (no trailing newline, empty lines)', () => {
    const buf = Buffer.from([...HANGUL_EUCKR, 0x0a, 0x0a, ...HANGUL_EUCKR]);
    expect(decodeContent(buf, 'euc-kr')).toBe('한글\n\n한글');
  });
});
