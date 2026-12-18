import { en, type I18nKey } from './en';
import { ko } from './ko';
import { zh } from './zh';
import { escapeHtml } from '../utils/html';

export type { I18nKey };

const dictionaries: Record<string, Record<I18nKey, string>> = { en, ko, zh };


class I18n {
  locale = $state('en');
  // Raw: only ever replaced whole, so a deep proxy over ~600 strings (a signal
  // per key read by every t()) buys nothing.
  private dict = $state.raw<Record<I18nKey, string>>(en);

  setLocale(loc: string) {
    // Extract language code from locale string (e.g., 'ko-KR' -> 'ko')
    const lang = loc.split('-')[0].split('_')[0].toLowerCase();
    this.locale = lang;
    this.dict = dictionaries[lang] ?? en;
  }

  /** The string for `key` with `{param}`s filled in. `html` escapes the
   *  values, for a string rendered with `{@html}`. */
  t(key: I18nKey, params?: Record<string, string | number>, html = false): string {
    // Every dictionary has every key (typed, and checked by the parity tests);
    // only a key that exists nowhere comes back as itself.
    const str = this.dict[key] ?? key;
    if (!params) return str;
    // One pass, so a value holding `{param}` (a tag named `{remote}`) isn't
    // filled in again; a function replacer keeps `$&` and the like literal.
    return str.replace(/\{(\w+)\}/g, (whole, name: string) => {
      if (!Object.hasOwn(params, name)) return whole;
      const value = String(params[name]);
      return html ? escapeHtml(value) : value;
    });
  }
}

export const i18n = new I18n();

/** Plain text, for Svelte text nodes and attributes, which escape it themselves. */
export function t(key: I18nKey, params?: Record<string, string | number>): string {
  return i18n.t(key, params);
}

/** Markup for `{@html}`: the values filled in are HTML-escaped, so a branch
 *  name like `a&b` can't inject markup. Plain text must use t(), or the
 *  escaped value shows up literally (`a&amp;b`). */
export function tHtml(key: I18nKey, params?: Record<string, string | number>): string {
  return i18n.t(key, params, true);
}

/** Apply the locale the extension baked into `<html lang>` before the first
 *  render, so the UI doesn't flash English until the setLocale message lands. */
export function initLocaleFromDocument(doc: Document = document): void {
  const lang = doc.documentElement.lang;
  if (lang) i18n.setLocale(lang);
}
