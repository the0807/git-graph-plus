import type { LanguageRegistration } from 'shiki';
import { requestFromHost } from './host-request';

// Ask the extension for the TextMate grammar an installed extension contributes
// for a VS Code language id (issue #60). Resolves null when there is none, so
// the caller can fall back to bundled Shiki grammars, and rejects when the
// extension doesn't answer in time: that is no answer for good, so the caller
// asks again for a later diff.

const REQUEST_TIMEOUT_MS = 10_000;

export function requestGrammar(languageId: string): Promise<LanguageRegistration[] | null> {
  return requestFromHost('grammarData', requestId => ({ type: 'getGrammar', payload: { requestId, languageId } }), REQUEST_TIMEOUT_MS)
    .promise.then(
      // The host only knows a grammar's name/scopeName; the rest is the raw
      // TextMate JSON Shiki consumes.
      ({ registrations }) => (Array.isArray(registrations) && registrations.length > 0 ? registrations as unknown as LanguageRegistration[] : null),
    );
}
