import type { HighlighterCore } from 'shiki';
import type { LanguageMaps, SyntaxTheme } from '../../../../src/utils/theme-types';
import { highlightFileLines } from './highlight-tokens';
import { ensureFileLanguage, ensureLanguage, type GrammarRequester } from './highlighter-languages';
import { ensureSyntaxTheme } from './highlighter-theme';

// Names used for a code block that are neither a file extension nor a grammar's.
const ALIASES: Record<string, string> = {
  shell: 'shellscript', console: 'shellscript', 'c++': 'cpp', 'c#': 'csharp', golang: 'go', makefile: 'make', jsonc: 'json',
};

export interface CodeHighlightOptions {
  /** What the block says after its opening marks (```ts). */
  info: string;
  /** The user's color theme, else `fallbackTheme` (Dark+ / Light+). */
  userTheme: SyntaxTheme | null;
  fallbackTheme: string;
  languages: LanguageMaps | null;
  requestGrammar: GrammarRequester;
  /** True once the result is no longer wanted. */
  stale: () => boolean;
}

/** Highlighted HTML of a code block; null when it names no known language, or went stale. */
export async function highlightCode(h: HighlighterCore, code: string, o: CodeHighlightOptions): Promise<string | null> {
  const name = o.info.trim().split(/[\s,{]/)[0].toLowerCase();
  if (!name) return null;
  const grammar = Object.hasOwn(ALIASES, name) ? ALIASES[name] : name;
  const lang = await ensureFileLanguage(h, `code.${name}`, o.languages, o.requestGrammar)
    ?? (await ensureLanguage(h, grammar) ? grammar : null);
  if (!lang || o.stale()) return null;
  const theme = o.userTheme ? await ensureSyntaxTheme(h, o.userTheme) : o.fallbackTheme;
  if (o.stale()) return null;
  const count = code.split('\n').length;
  const lines = await highlightFileLines(h, code, lang, theme, new Set(Array.from({ length: count }, (_, i) => i + 1)), o.stale);
  return lines && Array.from({ length: count }, (_, i) => lines.get(i + 1) ?? '').join('\n');
}
