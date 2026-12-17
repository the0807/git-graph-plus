import type { LanguageRegistration } from 'shiki';
import type { GrammarRegistration } from '../../../../src/utils/grammars';
import { requestFromHost } from './host-request';

// Ask the extension for the TextMate grammar an installed extension contributes
// for a VS Code language id (issue #60). Resolves null when there is none, so
// the caller can fall back to bundled Shiki grammars, and rejects when the
// extension doesn't answer in time: that is no answer for good, so the caller
// asks again for a later diff.

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * The host only knows a grammar's name/scopeName; the rest is an extension's
 * raw TextMate JSON. Shiki can use it when it has rules: top-level `patterns`,
 * or `injections` for a grammar that only adds to others.
 */
function isLanguageRegistration(g: GrammarRegistration): g is GrammarRegistration & LanguageRegistration {
  return Array.isArray(g.patterns) || (typeof g.injections === 'object' && g.injections !== null);
}

export function requestGrammar(languageId: string): Promise<LanguageRegistration[] | null> {
  return requestFromHost('grammarData', requestId => ({ type: 'getGrammar', payload: { requestId, languageId } }), REQUEST_TIMEOUT_MS)
    .promise.then(({ registrations }) => {
      const usable = (registrations ?? []).filter(isLanguageRegistration);
      return usable.length > 0 ? usable : null;
    });
}
