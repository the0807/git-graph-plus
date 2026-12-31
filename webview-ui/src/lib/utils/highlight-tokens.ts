import type { GrammarState, HighlighterCore, ThemedToken, TokensResult } from 'shiki';
import { activeShikiTheme } from './highlighter-theme';
import { escapeHtml } from './html';

// Bits of a token's fontStyle (vscode-textmate's FontStyle; -1 is "not set").
const ITALIC = 1;
const BOLD = 2;
const UNDERLINE = 4;
const STRIKETHROUGH = 8;

/** The CSS of a token: its theme color and font style, as in the editor. */
function tokenCss({ color, fontStyle = 0 }: ThemedToken): string {
  const css: string[] = [];
  if (color) css.push(`color:${color}`);
  if (fontStyle > 0) {
    if (fontStyle & ITALIC) css.push('font-style:italic');
    if (fontStyle & BOLD) css.push('font-weight:bold');
    const lines = [fontStyle & UNDERLINE && 'underline', fontStyle & STRIKETHROUGH && 'line-through'].filter(Boolean);
    if (lines.length > 0) css.push(`text-decoration:${lines.join(' ')}`);
  }
  return css.join(';');
}

function tokensToHtml(tokens: ThemedToken[] | undefined, fallback: string): string {
  if (!tokens) return escapeHtml(fallback);
  return tokens
    .map((token: ThemedToken) => {
      const css = tokenCss(token);
      const escaped = escapeHtml(token.content);
      return css ? `<span style="${css}">${escaped}</span>` : escaped;
    })
    .join('');
}

/** The file's lines as git numbers them: split at LF only (a lone CR is part
 *  of its line), without a CRLF line's CR. */
export function sourceLines(text: string): string[] {
  if (!text) return [];
  const lines = text.split('\n').map(line => line.endsWith('\r') ? line.slice(0, -1) : line);
  return text.endsWith('\n') ? lines.slice(0, -1) : lines;
}

// Shiki gives up on a line after 500 ms and leaves the rest of it uncoloured.
// On a busy machine a short line takes that long too: the first ones also wait
// for the grammar's patterns to be compiled. So only a long line, which could
// freeze the webview, keeps the limit.
const LONG_LINE = 2000;
const LONG_LINE_LIMIT_MS = 500;

/** Shiki's `tokenizeTimeLimit` (per line, 0 is none) for these lines. */
function timeLimit(lines: string[]): number {
  return lines.some(line => line.length > LONG_LINE) ? LONG_LINE_LIMIT_MS : 0;
}

export function highlightLineSync(
  h: HighlighterCore,
  content: string,
  lang: string,
  theme: string = activeShikiTheme(),
): string {
  if (!lang) return escapeHtml(content);
  try {
    const loadedLangs = h.getLoadedLanguages();
    if (!loadedLangs.includes(lang as never)) return escapeHtml(content);

    const tokens = h.codeToTokens(content, { lang: lang as never, theme, tokenizeTimeLimit: timeLimit([content]) });
    if (!tokens.tokens[0]) return escapeHtml(content);

    return tokensToHtml(tokens.tokens[0], content);
  } catch {
    return escapeHtml(content);
  }
}

/** Resolves on a later task, so input and rendering run in between. */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// Lines tokenized per call, and how long to work before yielding.
export const FILE_CHUNK_LINES = 20;
const FILE_SLICE_MS = 12;

/**
 * Shiki never hands an empty line to the grammar, so a construct that ends at
 * one stayed open: in Markdown an HTML block (`<p>...</p>`) left the rest of
 * the file uncoloured. A space makes it a blank line the grammar does see.
 */
function forGrammar(lines: string[]): string {
  return lines.map(line => line || ' ').join('\n');
}

/** How far a file has been coloured, to go on from there. */
export interface FileCursor {
  /** The lines done; a multiple of FILE_CHUNK_LINES, or the end. */
  line: number;
  state?: GrammarState;
}

export interface FileLinesOptions {
  /** Gets the lines done since the last time before each yield. */
  onSlice?: (lines: ReadonlyMap<number, string>) => void;
  /** Where to start, moved along as lines are done. */
  cursor?: FileCursor;
  /** Go on to this line, wanted or not, and no further. */
  to?: number;
  /** Asked before the lines from this index on: what to wait for first. */
  hold?: (line: number) => Promise<void> | null;
}

/**
 * HTML of the `wanted` lines (1-based) of a whole file. Tokenizes from the top
 * so multi-line constructs (block comments, template strings) colour right,
 * but stops after the last wanted line, and works in chunks carrying the
 * grammar state across them, yielding between time slices so a large file
 * never freezes the webview. Resolves null once `isCancelled()` is true.
 */
export async function highlightFileLines(
  h: HighlighterCore,
  content: string,
  lang: string,
  theme: string,
  wanted: ReadonlySet<number>,
  isCancelled: () => boolean,
  { onSlice, cursor = { line: 0 }, to, hold }: FileLinesOptions = {},
): Promise<Map<number, string> | null> {
  const out = new Map<number, string>();
  if (wanted.size === 0 && !to) return out;
  const lines = sourceLines(content);
  // Not spread into Math.max: too many arguments for a long diff.
  let last = to ?? 0;
  if (to === undefined) for (const n of wanted) last = Math.max(last, n);
  last = Math.min(last, lines.length);
  const plain = () => {
    for (const n of wanted) if (n <= lines.length) out.set(n, escapeHtml(lines[n - 1]));
    return out;
  };
  if (!lang || !h.getLoadedLanguages().includes(lang as never)) return plain();
  let fresh = new Map<number, string>();
  let sliceStart = performance.now();
  while (cursor.line < last) {
    if (isCancelled()) return null;
    const held = hold?.(cursor.line);
    if (held) {
      onSlice?.(fresh);
      fresh = new Map();
      await held;
      sliceStart = performance.now();
      continue;
    }
    const start = cursor.line;
    const end = Math.min(start + FILE_CHUNK_LINES, last);
    const chunk = lines.slice(start, end);
    let result: TokensResult;
    try {
      result = h.codeToTokens(forGrammar(chunk), {
        lang: lang as never,
        theme,
        grammarState: cursor.state,
        tokenizeTimeLimit: timeLimit(chunk),
      });
    } catch {
      return plain();
    }
    cursor.state = result.grammarState;
    cursor.line = end;
    for (let i = start; i < end; i++) {
      if (!wanted.has(i + 1)) continue;
      const html = lines[i] && tokensToHtml(result.tokens[i - start], lines[i]);
      out.set(i + 1, html);
      fresh.set(i + 1, html);
    }
    if (end < last && performance.now() - sliceStart > FILE_SLICE_MS) {
      onSlice?.(fresh);
      fresh = new Map();
      await yieldToEventLoop();
      sliceStart = performance.now();
    }
  }
  return isCancelled() ? null : out;
}
