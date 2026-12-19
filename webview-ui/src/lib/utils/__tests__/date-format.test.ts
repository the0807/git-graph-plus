import { describe, it, expect } from 'vitest';
import {
  formatLocaleDate,
  formatLongDate,
  formatPatternDate,
  formatRelativeDate,
  resolveLocale,
  dateWidthSamples,
  relativeWidthSamples,
} from '../date-format';

// Local-time date so token output doesn't depend on the runner's time zone.
const DATE = new Date(2026, 9, 31, 19, 2, 5); // Sat Oct 31 2026 19:02:05
const ISO = DATE.toISOString();

describe('resolveLocale', () => {
  it('returns undefined for empty input', () => {
    expect(resolveLocale(undefined)).toBeUndefined();
    expect(resolveLocale('  ')).toBeUndefined();
  });

  it('keeps a valid tag (trimmed)', () => {
    expect(resolveLocale(' en-CA ')).toBe('en-CA');
  });

  it('drops an invalid tag', () => {
    expect(resolveLocale('not a locale!!')).toBeUndefined();
  });
});

describe('formatLocaleDate / formatLongDate', () => {
  it('follows the given locale', () => {
    expect(formatLocaleDate(ISO, 'en-CA')).toContain('2026-10-31');
    expect(formatLocaleDate(ISO, 'en-US')).toContain('10/31/26');
  });

  it('long form spells the month and includes seconds', () => {
    const s = formatLongDate(ISO, 'en-US');
    expect(s).toContain('October 31, 2026');
    expect(s).toContain('7:02:05');
  });

  it('returns the input for invalid or empty dates', () => {
    expect(formatLocaleDate('nope')).toBe('nope');
    expect(formatLongDate('')).toBe('');
  });
});

describe('formatRelativeDate', () => {
  const now = DATE.getTime();
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  it('picks the largest unit that fits', () => {
    const cases: Array<[number, string]> = [
      [10_000, '10 seconds ago'],
      [5 * MIN, '5 minutes ago'],
      [3 * HOUR, '3 hours ago'],
      [DAY, 'yesterday'],
      [3 * DAY, '3 days ago'],
      [14 * DAY, '2 weeks ago'],
      [100 * DAY, '3 months ago'],
      [800 * DAY, '2 years ago'],
    ];
    expect(cases.map(([ms]) => formatRelativeDate(ago(ms), 'en', now))).toEqual(cases.map(([, text]) => text));
  });

  it('narrow style is compact', () => {
    expect(formatRelativeDate(ago(5 * MIN), 'en', now, 'narrow')).toBe('5m ago');
  });

  it('localizes', () => {
    expect(formatRelativeDate(ago(5 * MIN), 'ko', now)).toBe('5분 전');
  });

  it('returns the input for invalid dates', () => {
    expect(formatRelativeDate('bad', 'en', now)).toBe('bad');
  });
});

describe('formatPatternDate', () => {
  it('formats numeric tokens', () => {
    expect(formatPatternDate(ISO, 'YYYY-MM-DD HH:mm:ss')).toBe('2026-10-31 19:02:05');
    expect(formatPatternDate(ISO, 'YY/M/D H:m:s')).toBe('26/10/31 19:2:5');
    expect(formatPatternDate(ISO, 'hh:mm h')).toBe('07:02 7');
  });

  it('uses locale names and day period', () => {
    expect(formatPatternDate(ISO, 'dddd, MMMM D', 'en-US')).toBe('Saturday, October 31');
    expect(formatPatternDate(ISO, 'ddd MMM', 'en-US')).toBe('Sat Oct');
    expect(formatPatternDate(ISO, 'h:mm A', 'en-US')).toBe('7:02 PM');
    expect(formatPatternDate(ISO, 'h:mm a', 'en-US')).toBe('7:02 pm');
  });

  it('keeps bracketed text literal', () => {
    expect(formatPatternDate(ISO, 'YYYY [at] HH:mm [MM]')).toBe('2026 at 19:02 MM');
  });

  it('formats the UTC offset', () => {
    expect(formatPatternDate(ISO, 'Z')).toMatch(/^[+-]\d{2}:\d{2}$/);
    expect(formatPatternDate(ISO, 'ZZ')).toMatch(/^[+-]\d{4}$/);
  });

  it('returns the input for invalid dates', () => {
    expect(formatPatternDate('bad', 'YYYY')).toBe('bad');
  });
});

describe('dateWidthSamples', () => {
  it('relative samples are relative phrases', () => {
    const samples = dateWidthSamples('relative', 'default', '', 'en');
    expect(samples).toContain('59 minutes ago');
    expect(samples).toContain('yesterday');
  });

  it('absolute samples follow the locale or the custom pattern', () => {
    expect(dateWidthSamples('absolute', 'default', '', 'en-CA')[0]).toContain('2026-09-30');
    expect(dateWidthSamples('absolute', 'custom', 'MMMM', 'en-US')).toContain('September');
  });

  it('custom name patterns cover every month and weekday of the language', () => {
    expect(dateWidthSamples('absolute', 'custom', 'dddd', 'de')).toContain('Donnerstag');
    expect(dateWidthSamples('absolute', 'custom', 'MMMM', 'pl')).toContain('październik');
    // Both names in one string: the widest pair must be measured together.
    expect(dateWidthSamples('absolute', 'custom', 'dddd MMMM', 'de')).toContain('Donnerstag September');
  });

  it('numeric custom patterns keep the short sample list', () => {
    expect(dateWidthSamples('absolute', 'custom', 'YYYY-MM-DD HH:mm', 'en').length).toBeLessThanOrEqual(4);
    // Bracketed literal text is not a name token.
    expect(dateWidthSamples('absolute', 'custom', '[MMM] YYYY', 'en').length).toBeLessThanOrEqual(4);
  });

  it('relative samples follow the style', () => {
    expect(relativeWidthSamples('en', 'narrow')).toContain('11mo ago');
    expect(relativeWidthSamples('en')).toContain('11 months ago');
  });

  it('relative samples are narrower than full dates', () => {
    const longest = (xs: string[]) => Math.max(...xs.map(x => x.length));
    expect(longest(dateWidthSamples('relative', 'default', '', 'en')))
      .toBeLessThan(longest(dateWidthSamples('absolute', 'custom', 'dddd, MMMM D, YYYY h:mm A', 'en')));
  });
});
