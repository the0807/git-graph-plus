import type { HighlighterCore, LanguageRegistration } from 'shiki';
import type { LanguageMaps } from '../../../../src/utils/theme-types';
import { languageForName } from './file-language';

export type GrammarRequester = (languageId: string) => Promise<LanguageRegistration[] | null>;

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
