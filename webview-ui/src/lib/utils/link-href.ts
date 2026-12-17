import type { Tokens } from 'marked';
import { decodeMarkedText } from './html';

export { isHttpUrl } from '../../../../src/utils/http-url';

/** A marked link's real href. `<https://...>` autolinks are the one link form
 *  whose href marked escapes (`&` -> `&amp;`); a `[text](url)` href arrives
 *  as written and is left alone. */
export function markedLinkHref(l: Tokens.Link): string {
  return l.raw.startsWith('<') ? decodeMarkedText(l.href) : l.href;
}
