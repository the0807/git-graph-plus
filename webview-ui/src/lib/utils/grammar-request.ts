import type { LanguageRegistration } from 'shiki';
import { getVsCodeApi } from '../vscode-api';

// Ask the extension for the TextMate grammar an installed extension contributes
// for a VS Code language id (issue #60). Resolves null when there is none or
// the extension doesn't answer, so the caller can fall back to bundled Shiki
// grammars.

let counter = 0;
const REQUEST_TIMEOUT_MS = 10_000;

export function requestGrammar(languageId: string): Promise<LanguageRegistration[] | null> {
  const requestId = ++counter;
  return new Promise(resolve => {
    const done = (value: LanguageRegistration[] | null) => {
      window.removeEventListener('message', handler);
      clearTimeout(timer);
      resolve(value);
    };
    const handler = (event: MessageEvent) => {
      if (event.data?.type !== 'grammarData' || event.data.payload?.requestId !== requestId) return;
      const regs = event.data.payload.registrations;
      done(Array.isArray(regs) && regs.length > 0 ? regs : null);
    };
    const timer = setTimeout(() => done(null), REQUEST_TIMEOUT_MS);
    window.addEventListener('message', handler);
    getVsCodeApi().postMessage({ type: 'getGrammar', payload: { requestId, languageId } });
  });
}
