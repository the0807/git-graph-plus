// Decoding of file content that git hands back as raw bytes (diff bodies,
// `git show <ref>:<file>`, working-tree reads). See #101.
//
// Git stores file content as bytes and never transcodes it, so a file saved as
// EUC-KR / Shift_JIS / Windows-1252 comes out of `git diff` in that encoding.
// Decoding everything as UTF-8 turned those bytes into U+FFFD. We still try
// strict UTF-8 first, so valid UTF-8 output decodes exactly as before, and
// only bytes that are not valid UTF-8 go through the configured fallback
// encoding. The check runs per line because a diff mixes UTF-8 headers and
// paths with the file's own bytes in the hunk bodies.
//
// Kept free of any `vscode` import: the extension resolves the setting and
// injects the label via `GitService.setFallbackEncoding`.

import { isUtf8 } from 'buffer';
import { TextDecoder } from 'util';

const utf8Strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const fallbackDecoders = new Map<string, TextDecoder>();

// VS Code `files.encoding` ids (and common aliases) that the WHATWG encoding
// labels TextDecoder accepts spell differently. Keys are normalized (lower
// case, no '-', '_' or spaces).
const ALIASES: Record<string, string> = {
  euckr: 'euc-kr',
  cp949: 'euc-kr',
  windows949: 'euc-kr',
  uhc: 'euc-kr',
  shiftjis: 'shift_jis',
  sjis: 'shift_jis',
  cp932: 'shift_jis',
  windows31j: 'shift_jis',
  eucjp: 'euc-jp',
  cp936: 'gbk',
  gb2312: 'gbk',
  cp950: 'big5',
  big5hkscs: 'big5',
  macroman: 'macintosh',
  cp866: 'ibm866',
  koi8ru: 'koi8-u',
  iso885911: 'windows-874',
};

const UNICODE = new Set(['utf8', 'utf8bom', 'utf16le', 'utf16be', 'utf16', 'unicode']);

const normalize = (name: string) => name.trim().toLowerCase().replace(/[-_\s]/g, '');

/**
 * Map an encoding name (a VS Code `files.encoding` id such as `euckr` or a
 * WHATWG label such as `euc-kr`) to the label to use as the fallback decoder.
 * Returns null for UTF-8 / UTF-16 (nothing to fall back to, and UTF-16 can't
 * be split on newline bytes), for blank input and for encodings TextDecoder
 * doesn't support.
 */
export function resolveFallbackEncoding(name: string | null | undefined): string | null {
  if (typeof name !== 'string' || !name.trim()) return null;
  const key = normalize(name);
  if (UNICODE.has(key)) return null;
  // Patterned VS Code ids: windows1252 → windows-1252, iso885915 → iso-8859-15,
  // koi8r → koi8-r.
  const label = ALIASES[key]
    ?? key.replace(/^windows(\d+)$/, 'windows-$1').replace(/^iso8859(\d+)$/, 'iso-8859-$1').replace(/^koi8([ru])$/, 'koi8-$1');
  // Try the normalized form first, then the name as given (WHATWG labels such
  // as `x-mac-roman` lose their meaning once the dashes are stripped).
  for (const candidate of [label, name.trim()]) {
    try {
      const encoding = new TextDecoder(candidate).encoding;
      return encoding === 'utf-8' || encoding.startsWith('utf-16') ? null : encoding;
    } catch {
      // Not a label TextDecoder knows; try the next candidate.
    }
  }
  return null;
}

function fallbackDecoder(label: string): TextDecoder {
  let decoder = fallbackDecoders.get(label);
  if (!decoder) {
    decoder = new TextDecoder(label);
    fallbackDecoders.set(label, decoder);
  }
  return decoder;
}

/**
 * Decode file content bytes. Valid UTF-8 always decodes as UTF-8; with a
 * fallback label (from {@link resolveFallbackEncoding}), each line that is not
 * valid UTF-8 is decoded with it instead. Without one this matches
 * `buf.toString('utf8')`.
 */
export function decodeContent(buf: Buffer, fallback: string | null): string {
  if (!fallback) return buf.toString('utf8');
  // isUtf8 checks without throwing: a large legacy-encoded diff would
  // otherwise raise one exception per line.
  if (isUtf8(buf)) return utf8Strict.decode(buf);
  const decoder = fallbackDecoder(fallback);
  const lines: string[] = [];
  let start = 0;
  while (start <= buf.length) {
    let end = buf.indexOf(0x0a, start);
    if (end === -1) end = buf.length;
    const line = buf.subarray(start, end);
    lines.push(isUtf8(line) ? utf8Strict.decode(line) : decoder.decode(line));
    start = end + 1;
  }
  return lines.join('\n');
}
