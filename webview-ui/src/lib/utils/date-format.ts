/**
 * Date formatting for commit dates (issue #125). Everything goes through
 * `Intl` so month names, AM/PM, ordering and relative phrases follow the
 * locale; `locale` may be undefined to use the webview's default.
 */

/** Absolute date/time, or relative ("5 minutes ago"). */
export type DateType = 'absolute' | 'relative';
/** For absolute dates: the locale's own format, or a custom pattern. */
export type DateFormat = 'default' | 'custom';

export const DEFAULT_DATE_PATTERN = 'YYYY-MM-DD HH:mm';

/** Returns `locale` if Intl accepts it, otherwise undefined (webview default). */
export function resolveLocale(locale: string | undefined): string | undefined {
  const value = locale?.trim();
  if (!value) return undefined;
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(value).length > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

function parse(dateStr: string): Date | null {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? null : d;
}

/** Short locale date + time, e.g. `2026-10-31, 7:02 p.m.` for en-CA. */
export function formatLocaleDate(dateStr: string, locale?: string): string {
  const d = parse(dateStr);
  if (!d) return dateStr;
  return d.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
}

/** Long locale date + time with time zone, e.g. `October 30, 2026 at 7:02:22 p.m. PDT`. */
export function formatLongDate(dateStr: string, locale?: string): string {
  const d = parse(dateStr);
  if (!d) return dateStr;
  return d.toLocaleString(locale, { dateStyle: 'long', timeStyle: 'long' });
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30.4375 * DAY;
const YEAR = 365.25 * DAY;

/** Relative phrase such as `5 minutes ago`, `yesterday`, `2 weeks ago`
 *  (`narrow` style gives compact forms like `5m ago` where the locale has them). */
export function formatRelativeDate(
  dateStr: string,
  locale?: string,
  now: number = Date.now(),
  style: Intl.RelativeTimeFormatStyle = 'long',
): string {
  const d = parse(dateStr);
  if (!d) return dateStr;
  const diff = d.getTime() - now; // negative for the past
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style });
  const value = (unit: number) => Math.trunc(diff / unit);
  if (abs < MINUTE) return rtf.format(value(SECOND), 'second');
  if (abs < HOUR) return rtf.format(value(MINUTE), 'minute');
  if (abs < DAY) return rtf.format(value(HOUR), 'hour');
  if (abs < WEEK) return rtf.format(value(DAY), 'day');
  if (abs < MONTH) return rtf.format(value(WEEK), 'week');
  if (abs < YEAR) return rtf.format(value(MONTH), 'month');
  return rtf.format(value(YEAR), 'year');
}

// Longest tokens first so `MMMM` wins over `MM`; `[...]` is literal text.
const TOKEN_RE = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|m|ss|s|A|a|ZZ|Z/g;

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

function zone(d: Date, colon: boolean): string {
  const offset = -d.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  return `${sign}${pad(Math.floor(abs / 60))}${colon ? ':' : ''}${pad(abs % 60)}`;
}

/**
 * Formats with a moment/dayjs-style pattern. Tokens: `YYYY YY MMMM MMM MM M
 * DD D dddd ddd HH H hh h mm m ss s A a Z ZZ`; wrap literal text in `[...]`.
 * Month/weekday names and AM/PM come from the locale.
 */
export function formatPatternDate(dateStr: string, pattern: string, locale?: string): string {
  const d = parse(dateStr);
  if (!d) return dateStr;
  const name = (opts: Intl.DateTimeFormatOptions) => d.toLocaleString(locale, opts);
  const dayPeriod = () =>
    new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true })
      .formatToParts(d)
      .find(p => p.type === 'dayPeriod')?.value ?? (d.getHours() < 12 ? 'AM' : 'PM');
  const h = d.getHours();
  return pattern.replace(TOKEN_RE, (token, literal: string | undefined) => {
    if (literal !== undefined) return literal;
    switch (token) {
      case 'YYYY': return String(d.getFullYear());
      case 'YY': return pad(d.getFullYear() % 100);
      case 'MMMM': return name({ month: 'long' });
      case 'MMM': return name({ month: 'short' });
      case 'MM': return pad(d.getMonth() + 1);
      case 'M': return String(d.getMonth() + 1);
      case 'DD': return pad(d.getDate());
      case 'D': return String(d.getDate());
      case 'dddd': return name({ weekday: 'long' });
      case 'ddd': return name({ weekday: 'short' });
      case 'HH': return pad(h);
      case 'H': return String(h);
      case 'hh': return pad(h % 12 || 12);
      case 'h': return String(h % 12 || 12);
      case 'mm': return pad(d.getMinutes());
      case 'm': return String(d.getMinutes());
      case 'ss': return pad(d.getSeconds());
      case 's': return String(d.getSeconds());
      case 'A': return dayPeriod().toUpperCase();
      case 'a': return dayPeriod().toLowerCase();
      case 'Z': return zone(d, true);
      case 'ZZ': return zone(d, false);
      default: return token;
    }
  });
}

/**
 * Dates chosen to hit the widest output of most formats: two-digit months,
 * days and hours, long month/weekday names (September/Wednesday), both day
 * periods. Used to size the graph's date column to the current settings.
 */
const WIDE_DATES = [
  new Date(2026, 8, 30, 22, 58, 58), // Wed Sep 30, PM
  new Date(2026, 11, 28, 10, 58, 58), // Mon Dec 28, AM
  new Date(2026, 10, 25, 23, 58, 58), // Wed Nov 25, PM
  new Date(2026, 1, 25, 11, 58, 58), // Wed Feb 25, AM
];

const WIDE_RELATIVE: Array<[number, Intl.RelativeTimeFormatUnit]> = [
  [-59, 'second'], [-59, 'minute'], [-23, 'hour'], [-6, 'day'],
  [-4, 'week'], [-11, 'month'], [-88, 'year'], [-1, 'day'],
];

/** Representative widest-case strings for a format, for column sizing. */
export function dateWidthSamples(
  type: DateType,
  format: DateFormat,
  pattern: string,
  locale?: string,
): string[] {
  if (type === 'relative') {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    return WIDE_RELATIVE.map(([n, unit]) => rtf.format(n, unit));
  }
  if (format !== 'custom') {
    return WIDE_DATES.map(d => formatLocaleDate(d.toISOString(), locale));
  }
  const dates = usesNames(pattern) ? everyMonthAndWeekday() : WIDE_DATES;
  return [...new Set(dates.map(d => formatPatternDate(d.toISOString(), pattern, locale)))];
}

/** True if the pattern prints month or weekday names (`MMM`, `MMMM`, `ddd`, `dddd`). */
function usesNames(pattern: string): boolean {
  return /MMM|ddd/.test(pattern.replace(/\[[^\]]*\]/g, ''));
}

/**
 * Which month or weekday name is longest depends on the language (German
 * "Donnerstag", Polish "październik"), and a pattern can print both, so cover
 * every month with every weekday (days 22-28 hold one of each), in the AM and
 * the PM, with two-digit days and hours.
 */
function everyMonthAndWeekday(): Date[] {
  const dates: Date[] = [];
  for (let month = 0; month < 12; month++) {
    for (let day = 22; day <= 28; day++) {
      dates.push(new Date(2026, month, day, 10, 58, 58), new Date(2026, month, day, 22, 58, 58));
    }
  }
  return dates;
}
