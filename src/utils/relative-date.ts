// Relative dates ("3 days ago"), for the sidebar and the webview alike: one
// rule, so a stash reads the same in both. Free of vscode and Node imports.

/** A date string as a Date, or null when it isn't one. */
export function parseDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? null : d;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30.4375 * DAY;
const YEAR = 365.25 * DAY;

// The webview re-formats every visible row's date each tick; building a
// formatter is far costlier than using one, so keep one per locale and style.
const formatters = new Map<string, Intl.RelativeTimeFormat>();
function relativeFormatter(locale: string | undefined, style: Intl.RelativeTimeFormatStyle): Intl.RelativeTimeFormat {
  const key = `${locale ?? ''}\0${style}`;
  let rtf = formatters.get(key);
  if (!rtf) {
    rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style });
    formatters.set(key, rtf);
  }
  return rtf;
}

/** Relative phrase such as `5 minutes ago`, `yesterday`, `2 weeks ago`
 *  (`narrow` style gives compact forms like `5m ago` where the locale has them). */
export function formatRelativeDate(
  dateStr: string,
  locale?: string,
  now: number = Date.now(),
  style: Intl.RelativeTimeFormatStyle = 'long',
): string {
  const d = parseDate(dateStr);
  if (!d) return dateStr;
  const diff = d.getTime() - now; // negative for the past
  const abs = Math.abs(diff);
  const rtf = relativeFormatter(locale, style);
  const value = (unit: number) => Math.trunc(diff / unit);
  if (abs < MINUTE) return rtf.format(value(SECOND), 'second');
  if (abs < HOUR) return rtf.format(value(MINUTE), 'minute');
  if (abs < DAY) return rtf.format(value(HOUR), 'hour');
  if (abs < WEEK) return rtf.format(value(DAY), 'day');
  if (abs < MONTH) return rtf.format(value(WEEK), 'week');
  if (abs < YEAR) return rtf.format(value(MONTH), 'month');
  return rtf.format(value(YEAR), 'year');
}

/**
 * Sidebar date text: "3 days ago · Jan 5, 2024, 10:00" in the given locale.
 * Callers pass `vscode.env.language`. Returns the input unchanged if it isn't
 * a date.
 */
export function formatRelativeAndAbsolute(iso: string, locale: string, now: number = Date.now()): string {
  const d = parseDate(iso);
  if (!d) return iso;
  const absolute = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  return `${formatRelativeDate(iso, locale, now)} · ${absolute}`;
}
