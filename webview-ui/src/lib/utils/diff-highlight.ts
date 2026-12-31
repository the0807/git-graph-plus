import type { HighlighterCore } from 'shiki';
import type { DiffData, DiffMode } from '../types';
import type { LanguageMaps, SyntaxTheme } from '../../../../src/utils/theme-types';
import type { DrawnLines, LineCount } from './drawn-lines';
import { FILE_CHUNK_LINES, highlightFileLines, highlightLineSync, sourceLines, yieldToEventLoop, type FileCursor } from './highlight-tokens';
import { ensureFileLanguage, type GrammarRequester } from './highlighter-languages';
import { ensureSyntaxTheme } from './highlighter-theme';

/** Past this many diff lines the diff is shown as plain text: their colours would take too much memory. */
export const MAX_HIGHLIGHT_LINES = 100_000;
/** With more file lines than this above the first one shown, highlight line by
 *  line instead of the file from its top: the colours would be long in coming. */
const MAX_LINES_ABOVE = 8000;
/** How long to highlight line by line before yielding, so a long diff doesn't freeze the panel. */
const SLICE_MS = 12;
/** The colours show as they come, but not after every line: each time, the lines in view are drawn again. */
const PROGRESS_MS = 50;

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

/** How many lines at the top of a file are the same on both sides, as far as
 *  both are wanted, in whole chunks. */
function sharedLines(content: NonNullable<DiffData['content']>, ...wanted: ReadonlySet<number>[]): number {
  let most = Infinity;
  for (const lines of wanted) {
    let last = 0;
    for (const n of lines) last = Math.max(last, n);
    most = Math.min(most, last);
  }
  const before = sourceLines(content.oldText), after = sourceLines(content.newText);
  most = Math.min(most, before.length, after.length);
  let same = 0;
  while (same < most && before[same] === after[same]) same++;
  return same - same % FILE_CHUNK_LINES;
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
  /** Gets the lines done so far, from the top, every now and then: each time
   *  the map that is returned in the end. `caughtUp`: all that is needed for
   *  now is there. */
  onProgress?: (lines: ReadonlyMap<string, string>, caughtUp: boolean) => void;
  /** Go only as far as these need, and on when there are more. Else all lines
   *  are done at once. */
  drawn?: DrawnLines;
}

/**
 * Highlighted HTML for a diff's shown lines, keyed `old:<n>` / `new:<n>` by
 * file line when the whole file is at hand, else `<hunk.oldStart>-<index>`.
 * Empty when nothing can highlight the file; null when it went stale first.
 */
export async function highlightDiff(h: HighlighterCore, diff: DiffData, o: DiffHighlightOptions): Promise<Map<string, string> | null> {
  const { hunks, stale } = o;
  let reported = -Infinity;
  /** Whether to report now. The first lines are reported at once. */
  const due = () => {
    if (!o.onProgress || stale() || performance.now() - reported < PROGRESS_MS) return false;
    reported = performance.now();
    return true;
  };
  // How many go through lines, and how many of them wait to go on.
  let running = 1, held = 0;
  const tellCaughtUp = (map: ReadonlyMap<string, string>) => {
    if (held > 0 && held === running && !stale()) o.onProgress?.(map, true);
  };
  /** Before the lines from an index on: what to wait for. */
  const holdFor = (counts: readonly LineCount[], map: ReadonlyMap<string, string>) => (line: number) => {
    const wait = o.drawn?.hold(counts, line);
    if (!wait) return null;
    held++;
    // Once the caller has added what it did so far.
    return Promise.resolve().then(() => {
      tellCaughtUp(map);
      return wait;
    }).then(() => { held--; });
  };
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
    // The sets are in line order.
    const firstOf = (s: Set<number>) => s.values().next().value ?? 0;
    if (firstOf(oldWanted) + firstOf(newWanted) <= MAX_LINES_ABOVE) {
      const [oldLang, newLang] = await Promise.all([
        oldWanted.size ? fileLanguage(oldPath) : Promise.resolve(null),
        newWanted.size ? fileLanguage(newPath) : Promise.resolve(null),
      ]);
      if (stale()) return null;
      const map = new Map<string, string>();
      const sides: Array<{ side: 'old' | 'new'; lang: string | null; text: string; wanted: Set<number> }> = [
        { side: 'old', lang: oldLang, text: diff.content.oldText, wanted: oldWanted },
        { side: 'new', lang: newLang, text: diff.content.newText, wanted: newWanted },
      ];
      // In turns, so that the top of the diff has its colours on both sides first.
      const add = (side: string, lines: ReadonlyMap<number, string>) => lines.forEach((html, n) => map.set(`${side}:${n}`, html));
      const report = () => { if (due()) o.onProgress?.(map, false); };
      // What is above the first change is the same on both sides: coloured once.
      const top: FileCursor = { line: 0 };
      const shared = oldLang && oldLang === newLang ? sharedLines(diff.content, oldWanted, newWanted) : 0;
      if (oldLang && shared > 0) {
        const addShared = (lines: ReadonlyMap<number, string>) => {
          for (const { side, wanted } of sides) add(side, new Map([...lines].filter(([n]) => wanted.has(n))));
        };
        const wanted = new Set([...oldWanted, ...newWanted].filter(n => n <= shared));
        const lines = await highlightFileLines(h, diff.content.newText, oldLang, theme, wanted, stale, {
          onSlice: some => { addShared(some); report(); }, cursor: top, to: shared, hold: holdFor(['old', 'new'], map),
        });
        if (!lines) return null;
        addShared(lines);
      }
      running = sides.length;
      const done = await Promise.all(sides.map(async ({ side, lang, text, wanted }) => {
        const lines = lang ? await highlightFileLines(h, text, lang, theme, wanted, stale, {
          onSlice: some => { add(side, some); report(); }, cursor: { ...top }, hold: holdFor([side], map),
        }) : new Map<number, string>();
        // All of them: when a grammar gives up on the way, the first ones are plain too.
        if (lines) add(side, lines);
        running--;
        tellCaughtUp(map);
        return lines !== null;
      }));
      return done.every(Boolean) ? map : null;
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
  const hold = holdFor(['all'], map);
  let sliceStart = performance.now();
  for (const [index, { key, content }] of flat.entries()) {
    for (let wait = hold(index); wait; wait = hold(index)) {
      await wait;
      if (stale()) return null;
      sliceStart = performance.now();
    }
    map.set(key, highlightLineSync(h, content, lang, theme));
    // Yield so user interaction (scroll, switch file) can interrupt mid-pass.
    if (performance.now() - sliceStart > SLICE_MS) {
      if (due()) o.onProgress?.(map, false);
      await yieldToEventLoop();
      if (stale()) return null;
      sliceStart = performance.now();
    }
  }
  return stale() ? null : map;
}
