import * as path from 'path';
import { parse as parseJsonc } from 'jsonc-parser';

// TextMate grammars contributed by installed extensions, so the diff view can
// highlight every language the editor does (issue #60). Pure: no vscode import.

export interface GrammarContribution {
  language?: string;
  scopeName: string;
  path: string;
}

/** A grammar ready for Shiki's `loadLanguage`: the grammar JSON plus a name. */
export type GrammarRegistration = { name: string; scopeName: string } & Record<string, unknown>;

type GrammarContributionRaw = { language?: string; scopeName?: string; path?: string };
/** vscode.Extension's packageJSON is untyped; we read contributes.grammars. */
interface GrammarExtension { extensionPath: string; packageJSON: unknown }

export function collectGrammars(extensions: readonly GrammarExtension[]): GrammarContribution[] {
  const seen = new Set<string>();
  const out: GrammarContribution[] = [];
  for (const ext of extensions) {
    const list = (ext.packageJSON as { contributes?: { grammars?: GrammarContributionRaw[] } } | undefined)?.contributes?.grammars;
    for (const g of Array.isArray(list) ? list : []) {
      if (typeof g?.scopeName !== 'string' || typeof g.path !== 'string' || seen.has(g.scopeName)) continue;
      seen.add(g.scopeName);
      out.push({ language: g.language, scopeName: g.scopeName, path: path.join(ext.extensionPath, g.path) });
    }
  }
  return out;
}

/** Scopes another grammar pulls in via `include: "source.css"` / `"source.css#x"`. */
function referencedScopes(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const n of node) referencedScopes(n, out);
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'include' && typeof v === 'string' && !v.startsWith('#') && !v.startsWith('$')) {
        out.add(v.split('#')[0]);
      } else {
        referencedScopes(v, out);
      }
    }
  }
}

// Markdown alone references ~60 fenced-code grammars (~3MB); cap the extras.
const DEFAULT_MAX_BYTES = 1_000_000;

/**
 * The grammar for `languageId` first, followed by the JSON grammars it
 * includes (transitively) while they fit in `maxBytes`. Grammars that can't be
 * read or aren't JSON (.tmLanguage plists) are skipped; missing includes just
 * go unhighlighted. Null when the language itself has no usable grammar.
 */
export async function loadGrammarBundle(
  languageId: string,
  grammars: readonly GrammarContribution[],
  readFile: (p: string) => Promise<string>,
  maxBytes = DEFAULT_MAX_BYTES,
): Promise<GrammarRegistration[] | null> {
  const main = grammars.find(g => g.language === languageId);
  if (!main) return null;

  const byScope = new Map(grammars.map(g => [g.scopeName, g]));
  const out: GrammarRegistration[] = [];
  const visited = new Set<string>();
  let bytes = 0;

  const queue: GrammarContribution[] = [main];
  while (queue.length > 0) {
    const g = queue.shift()!;
    if (visited.has(g.scopeName)) continue;
    visited.add(g.scopeName);
    if (!g.path.toLowerCase().endsWith('.json')) {
      if (g === main) return null;
      continue;
    }
    let text: string;
    try {
      text = await readFile(g.path);
    } catch {
      if (g === main) return null;
      continue;
    }
    if (g !== main && bytes + text.length > maxBytes) continue;
    const doc = parseJsonc(text, [], { allowTrailingComma: true }) as Record<string, unknown> | undefined;
    if (!doc || typeof doc !== 'object') {
      if (g === main) return null;
      continue;
    }
    bytes += text.length;
    out.push({ ...doc, name: g.language ?? g.scopeName, scopeName: g.scopeName });

    const refs = new Set<string>();
    referencedScopes(doc, refs);
    for (const scope of refs) {
      const dep = byScope.get(scope);
      if (dep && !visited.has(scope)) queue.push(dep);
    }
  }
  return out;
}
