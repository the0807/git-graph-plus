import type { HighlighterCore } from 'shiki';
import type { DiffData, DiffMode } from '../types';
import type { LanguageMaps, SyntaxTheme } from '../../../../src/utils/theme-types';
import { highlightFileLines, highlightLineSync, yieldToEventLoop } from './highlight-tokens';
import { ensureFileLanguage, type GrammarRequester } from './highlighter-languages';
import { ensureSyntaxTheme } from './highlighter-theme';

/** Past this many diff lines the diff is shown as plain text. */
export const MAX_HIGHLIGHT_LINES = 5000;
/** Past this many file lines, highlight line by line instead of the whole file. */
const MAX_FULL_FILE_HIGHLIGHT_LINES = 8000;
/** Lines highlighted between yields to the event loop, so a long diff doesn't freeze the panel. */
const CHUNK_SIZE = 250;

/**
 * Line numbers of one side of the file that the view shows: deleted lines on
 * the old side, added lines on the new one, and context lines on the new
 * side, or on both side by side.
 */
export function wantedLineNumbers(hunks: DiffData['hunks'], side: 'old' | 'new', mode: DiffMode): Set<number> {
  const out = new Set<number>();
  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      const shown = side === 'old'
        ? line.type === 'delete' || (mode === 'side-by-side' && line.type === 'context')
        : line.type !== 'delete';
      const n = side === 'old' ? line.oldLineNumber : line.newLineNumber;
      if (shown && n !== undefined) out.add(n);
    }
  }
  return out;
}

export interface DiffHighlightOptions {
  /** The hunks the view renders: only those are highlighted. */
  hunks: DiffData['hunks'];
  mode: DiffMode;
  /** The user's color theme, else `fallbackTheme` (Dark+ / Light+). */
  userTheme: SyntaxTheme | null;
  fallbackTheme: string;
  languages: LanguageMaps | null;
  requestGrammar: GrammarRequester;
  /** True once the result is no longer wanted (another file, a theme switch). */
  stale: () => boolean;
}

/**
 * Highlighted HTML for a diff's shown lines, keyed `old:<n>` / `new:<n>` by
 * file line when the whole file is at hand, else `<hunk.oldStart>-<index>`.
 * Empty when nothing can highlight the file; null when it went stale first.
 */
export async function highlightDiff(h: HighlighterCore, diff: DiffData, o: DiffHighlightOptions): Promise<Map<string, string> | null> {
  const { hunks, stale } = o;
  const theme = o.userTheme ? await ensureSyntaxTheme(h, o.userTheme) : o.fallbackTheme;
  if (stale()) return null;
  const newPath = diff.content?.newPath ?? diff.newFile ?? diff.file;
  const oldPath = diff.content?.oldPath ?? diff.oldFile ?? diff.file;
  // Grammars load on demand (the editor's grammar from an installed
  // extension, else a bundled one).
  const fileLanguage = (path: string) => ensureFileLanguage(h, path, o.languages, o.requestGrammar);

  if (diff.content) {
    const oldWanted = wantedLineNumbers(hunks, 'old', o.mode);
    const newWanted = wantedLineNumbers(hunks, 'new', o.mode);
    // Whole-file pass: tokenizing each side from the top keeps multi-line
    // constructs (block comments, template strings) coloured correctly.
    // Only the lines up to the last shown one need tokenizing.
    const maxOf = (s: Set<number>) => (s.size ? Math.max(...s) : 0);
    if (maxOf(oldWanted) + maxOf(newWanted) <= MAX_FULL_FILE_HIGHLIGHT_LINES) {
      const [oldLang, newLang] = await Promise.all([
        oldWanted.size ? fileLanguage(oldPath) : Promise.resolve(null),
        newWanted.size ? fileLanguage(newPath) : Promise.resolve(null),
      ]);
      if (stale()) return null;
      const map = new Map<string, string>();
      const sides = [
        { side: 'old', lang: oldLang, text: diff.content.oldText, wanted: oldWanted },
        { side: 'new', lang: newLang, text: diff.content.newText, wanted: newWanted },
      ];
      for (const { side, lang, text, wanted } of sides) {
        if (!lang) continue;
        const lines = await highlightFileLines(h, text, lang, theme, wanted, stale);
        if (!lines) return null;
        lines.forEach((html, n) => map.set(`${side}:${n}`, html));
      }
      return map;
    }
  }

  // Per-line fallback; plain text when nothing can highlight this file.
  const lang = (await fileLanguage(newPath)) ?? (oldPath !== newPath ? await fileLanguage(oldPath) : null);
  if (stale()) return null;
  if (!lang) return new Map();
  const map = new Map<string, string>();
  const flat: Array<{ key: string; content: string }> = [];
  for (const hunk of hunks) {
    hunk.lines.forEach((line, i) => flat.push({ key: `${hunk.oldStart}-${i}`, content: line.content }));
  }
  for (let i = 0; i < flat.length; i += CHUNK_SIZE) {
    if (stale()) return null;
    const end = Math.min(i + CHUNK_SIZE, flat.length);
    for (let j = i; j < end; j++) map.set(flat[j].key, highlightLineSync(h, flat[j].content, lang, theme));
    // Yield so user interaction (scroll, switch file) can interrupt mid-pass.
    if (end < flat.length) await yieldToEventLoop();
  }
  return stale() ? null : map;
}
