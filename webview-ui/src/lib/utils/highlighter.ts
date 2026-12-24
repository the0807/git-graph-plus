import type { GrammarState, HighlighterCore, RegexEngine, ThemedToken, TokensResult, LanguageRegistration } from 'shiki';
import { escapeHtml } from './html';
import { languageForName } from './file-language';
import type { LanguageMaps, SyntaxTheme } from '../../../../src/utils/theme-types';

export type { LanguageMaps, SyntaxTheme };

export type GrammarRequester = (languageId: string) => Promise<LanguageRegistration[] | null>;

let highlighter: HighlighterCore | null = null;
let loadingPromise: Promise<HighlighterCore> | null = null;

const LANG_MAP: Record<string, string> = {
  js: 'javascript', jsx: 'jsx', ts: 'typescript', tsx: 'tsx',
  json: 'json', html: 'html', css: 'css', scss: 'scss',
  py: 'python', go: 'go', rs: 'rust', java: 'java',
  c: 'c', cpp: 'cpp', h: 'c', hpp: 'cpp',
  sh: 'shellscript', bash: 'shellscript', zsh: 'shellscript',
  yaml: 'yaml', yml: 'yaml', md: 'markdown', mdx: 'mdx',
  sql: 'sql', xml: 'xml', svg: 'xml',
  toml: 'toml', ini: 'ini', dockerfile: 'dockerfile',
  vue: 'vue', svelte: 'svelte', astro: 'astro',
  rb: 'ruby', php: 'php', swift: 'swift', kt: 'kotlin',
  cs: 'csharp', fs: 'fsharp',
  graphql: 'graphql', gql: 'graphql',
  txt: '', '': '',
};

// One dynamic import per Shiki grammar. Languages are pulled in on demand the
// first time a diff needs them (see ensureLanguage) instead of being bundled
// into the highlighter at init — keeps first-open light while still covering
// every language LANG_MAP can resolve to. Every value here must have a matching
// LANG_MAP entry, otherwise the grammar can never be requested.
const LANG_LOADERS: Record<string, () => Promise<unknown>> = {
  javascript: () => import('shiki/langs/javascript.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  scss: () => import('shiki/langs/scss.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  shellscript: () => import('shiki/langs/shellscript.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  mdx: () => import('shiki/langs/mdx.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  ini: () => import('shiki/langs/ini.mjs'),
  dockerfile: () => import('shiki/langs/dockerfile.mjs'),
  vue: () => import('shiki/langs/vue.mjs'),
  svelte: () => import('shiki/langs/svelte.mjs'),
  astro: () => import('shiki/langs/astro.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  fsharp: () => import('shiki/langs/fsharp.mjs'),
  graphql: () => import('shiki/langs/graphql.mjs'),
  make: () => import('shiki/langs/make.mjs'),
};

// Single-file component grammars delegate parts of the document to embedded
// languages. Load those eagerly with the container grammar so `<script lang="ts">`
// and `<style lang="scss">` blocks don't depend on a previous standalone TS/CSS
// diff having warmed the Shiki language cache.
const EMBEDDED_LANGS: Record<string, string[]> = {
  vue: ['html', 'css', 'scss', 'javascript', 'typescript', 'json'],
  svelte: ['html', 'css', 'scss', 'javascript', 'typescript'],
  astro: ['html', 'css', 'scss', 'javascript', 'typescript'],
};

export function detectLanguage(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const base = filename.split('/').pop()?.toLowerCase() ?? '';

  if (base === 'dockerfile') return 'dockerfile';
  if (base === 'makefile') return 'make';

  return LANG_MAP[ext] ?? '';
}

/**
 * Oniguruma (WebAssembly), the regex engine the editor tokenizes with: several
 * times faster than the JavaScript engine here, and it runs every pattern of
 * an extension's grammar. The JavaScript engine is the fallback should the
 * WebAssembly fail to load.
 */
async function createRegexEngine(): Promise<RegexEngine> {
  try {
    const { createOnigurumaEngine } = await import('shiki/engine/oniguruma');
    return await createOnigurumaEngine(import('shiki/wasm'));
  } catch {
    const { createJavaScriptRegexEngine } = await import('shiki/engine/javascript');
    // forgiving: grammars from installed extensions may use Oniguruma features
    // the JS engine can't express; skip those patterns instead of failing.
    return createJavaScriptRegexEngine({ forgiving: true });
  }
}

export async function getHighlighter(): Promise<HighlighterCore> {
  if (highlighter) return highlighter;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const { createHighlighterCore } = await import('shiki');
    const engine = await createRegexEngine();

    // Both VS Code themes are loaded so we can match the editor's light/dark
    // appearance (see activeShikiTheme). Grammars start empty and load lazily.
    const h = await createHighlighterCore({
      themes: [
        import('shiki/themes/dark-plus.mjs'),
        import('shiki/themes/light-plus.mjs'),
      ],
      langs: [],
      engine,
    });

    highlighter = h;
    return h;
  })();
  // Let a later call retry rather than caching the failure forever.
  loadingPromise.catch(() => { loadingPromise = null; });

  return loadingPromise;
}

// Dedupe concurrent loads of the same grammar so a multi-file diff session
// imports each language at most once.
const langLoadPromises = new Map<string, Promise<void>>();

/**
 * Ensure the grammar for `lang` is loaded into the highlighter. Returns true
 * once the language is available, false if it has no loader or the import
 * failed. Safe to call repeatedly — already-loaded languages resolve instantly.
 */
export async function ensureLanguage(h: HighlighterCore, lang: string): Promise<boolean> {
  if (!lang) return false;
  if (h.getLoadedLanguages().includes(lang as never)) return true;
  const loader = LANG_LOADERS[lang];
  if (!loader) return false;

  let p = langLoadPromises.get(lang);
  if (!p) {
    p = Promise.all((EMBEDDED_LANGS[lang] ?? []).map(dep => ensureLanguage(h, dep)))
      .then(() => loader())
      .then(mod => {
        const grammar = (mod as { default: LanguageRegistration[] }).default;
        return h.loadLanguage(grammar);
      })
      .then(() => {});
    langLoadPromises.set(lang, p);
  }
  try {
    await p;
    return h.getLoadedLanguages().includes(lang as never);
  } catch {
    // Let a later call retry rather than caching the failure forever.
    langLoadPromises.delete(lang);
    return false;
  }
}

/** The VS Code language id the editor would assign to `path`. */
export function vscodeLanguageId(path: string, maps: LanguageMaps | null): string | undefined {
  if (!maps) return undefined;
  return languageForName(maps, path.toLowerCase().split('/').pop() ?? '');
}

// VS Code language ids whose bundled Shiki grammar has a different name.
const BUILTIN_ALIASES: Record<string, string> = {
  typescriptreact: 'tsx',
  javascriptreact: 'jsx',
  jsonc: 'json',
  makefile: 'make',
};

// languageId -> Shiki name of the loaded extension grammar (null: none usable).
// A request that failed (no answer in time) is dropped, to be asked again.
const userLangPromises = new Map<string, Promise<string | null>>();

async function loadUserGrammar(
  h: HighlighterCore,
  languageId: string,
  request: GrammarRequester,
): Promise<string | null> {
  const regs = await request(languageId);
  if (!regs) return null;
  // Prefix names so extension grammars never shadow the bundled ones that are
  // used as fallbacks; includes resolve by scopeName, so this is safe.
  const named = regs.map((r, i) => ({ ...r, name: i === 0 ? `vsc-${languageId}` : `vsc-${r.name}` }));
  try {
    await h.loadLanguage(...named);
  } catch {
    return null;
  }
  return named[0].name;
}

/**
 * Load a grammar for `path` and return the Shiki language name to highlight it
 * with: the grammar an installed extension contributes for the file's VS Code
 * language when there is one (what the editor uses), otherwise a bundled Shiki
 * grammar. Null when nothing can highlight the file.
 */
export async function ensureFileLanguage(
  h: HighlighterCore,
  path: string,
  maps: LanguageMaps | null,
  request: GrammarRequester,
): Promise<string | null> {
  const languageId = vscodeLanguageId(path, maps);
  if (languageId) {
    let p = userLangPromises.get(languageId);
    if (!p) {
      p = loadUserGrammar(h, languageId, request);
      userLangPromises.set(languageId, p);
    }
    let name: string | null;
    try {
      name = await p;
    } catch {
      // No answer this time: highlight with a bundled grammar now, ask again next time.
      if (userLangPromises.get(languageId) === p) userLangPromises.delete(languageId);
      name = null;
    }
    if (name) return name;
    const builtin = BUILTIN_ALIASES[languageId] ?? languageId;
    if (LANG_LOADERS[builtin] && await ensureLanguage(h, builtin)) return builtin;
  }
  const fallback = detectLanguage(path);
  return fallback && await ensureLanguage(h, fallback) ? fallback : null;
}

// Shiki cannot unload a theme, so every user theme is loaded under this one
// name, replacing the last: a new name per theme change would keep each old
// theme in memory for the life of the webview.
const USER_THEME = 'vsc-user-theme';
let loadedUserTheme: { theme: SyntaxTheme; name: Promise<string | null> } | null = null;

/**
 * Load the user's color theme into Shiki and return its name; Dark+/Light+
 * (matching the editor's light/dark kind) without one or if it fails to load.
 */
export async function ensureSyntaxTheme(h: HighlighterCore, theme: SyntaxTheme | null): Promise<string> {
  if (!theme) return activeShikiTheme();
  if (loadedUserTheme?.theme !== theme) {
    const name = h.loadTheme({ name: USER_THEME, type: theme.type, colors: theme.colors, tokenColors: theme.tokenColors } as never)
      .then(() => {
        // Shiki skips re-applying a theme whose name it applied last, which
        // would keep the replaced theme's colors: switch away so the next
        // highlight applies the new one.
        h.setTheme(activeShikiTheme());
        return USER_THEME;
      })
      .catch(() => null);
    loadedUserTheme = { theme, name };
  }
  return (await loadedUserTheme.name) ?? activeShikiTheme();
}

export function warmHighlighterLanguages(langs: string[] = ['vue', 'svelte', 'astro']): void {
  void getHighlighter()
    .then(h => Promise.all(langs.map(lang => ensureLanguage(h, lang))))
    // Only a warm-up: a language that fails here is loaded again on first use.
    .catch(() => {});
}

/** Theme that matches the current VS Code color theme, so highlighted tokens
 *  sit correctly on the diff background (dark-plus on dark, light-plus on light).
 *  VS Code gives a high-contrast light theme its own class, not `vscode-light`. */
export function activeShikiTheme(): 'dark-plus' | 'light-plus' {
  const classes = typeof document === 'undefined' ? null : document.body.classList;
  return classes?.contains('vscode-light') || classes?.contains('vscode-high-contrast-light')
    ? 'light-plus'
    : 'dark-plus';
}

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

/** Load the grammars of common component files once the page is idle. Returns
 *  what cancels it. */
export function scheduleHighlighterWarmup(): () => void {
  const run = () => warmHighlighterLanguages(['vue', 'svelte', 'astro']);
  const win = window as Window & {
    requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number;
    cancelIdleCallback?: (handle: number) => void;
  };
  if (win.requestIdleCallback) {
    const handle = win.requestIdleCallback(run, { timeout: 2500 });
    return () => win.cancelIdleCallback?.(handle);
  }
  const handle = window.setTimeout(run, 1000);
  return () => window.clearTimeout(handle);
}
