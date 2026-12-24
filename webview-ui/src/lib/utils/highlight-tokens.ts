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
function sourceLines(text: string): string[] {
  if (!text) return [];
  const lines = text.split('\n').map(line => line.endsWith('\r') ? line.slice(0, -1) : line);
  return text.endsWith('\n') ? lines.slice(0, -1) : lines;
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

    const tokens = h.codeToTokens(content, { lang: lang as never, theme });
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
const FILE_CHUNK_LINES = 20;
const FILE_SLICE_MS = 12;

/**
 * Shiki never hands an empty line to the grammar, so a construct that ends at
 * one stayed open: in Markdown an HTML block (`<p>...</p>`) left the rest of
 * the file uncoloured. A space makes it a blank line the grammar does see.
 */
function forGrammar(lines: string[]): string {
  return lines.map(line => line || ' ').join('\n');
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
): Promise<Map<number, string> | null> {
  const out = new Map<number, string>();
  if (wanted.size === 0) return out;
  const lines = sourceLines(content);
  const last = Math.min(Math.max(...wanted), lines.length);
  const plain = () => {
    for (const n of wanted) if (n <= lines.length) out.set(n, escapeHtml(lines[n - 1]));
    return out;
  };
  if (!lang || !h.getLoadedLanguages().includes(lang as never)) return plain();
  let state: GrammarState | undefined;
  let sliceStart = performance.now();
  for (let start = 0; start < last; start += FILE_CHUNK_LINES) {
    if (isCancelled()) return null;
    const end = Math.min(start + FILE_CHUNK_LINES, last);
    let result: TokensResult;
    try {
      result = h.codeToTokens(forGrammar(lines.slice(start, end)), {
        lang: lang as never,
        theme,
        grammarState: state,
      });
    } catch {
      return plain();
    }
    state = result.grammarState;
    for (let i = start; i < end; i++) {
      if (wanted.has(i + 1)) out.set(i + 1, lines[i] && tokensToHtml(result.tokens[i - start], lines[i]));
    }
    if (end < last && performance.now() - sliceStart > FILE_SLICE_MS) {
      await yieldToEventLoop();
      sliceStart = performance.now();
    }
  }
  return isCancelled() ? null : out;
}
