import type { HighlighterCore, RegexEngine } from 'shiki';
import { ensureLanguage } from './highlighter-languages';

let highlighter: HighlighterCore | null = null;
let loadingPromise: Promise<HighlighterCore> | null = null;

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

export function warmHighlighterLanguages(langs: string[] = ['vue', 'svelte', 'astro']): void {
  void getHighlighter()
    .then(h => Promise.all(langs.map(lang => ensureLanguage(h, lang))))
    // Only a warm-up: a language that fails here is loaded again on first use.
    .catch(() => {});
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
