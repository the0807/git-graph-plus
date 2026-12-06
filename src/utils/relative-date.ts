/**
 * Sidebar date text: "3 days ago · Jan 5, 2024, 10:00" in the given locale.
 * Pure (no vscode import) so it can be unit-tested; callers pass
 * `vscode.env.language`. Returns the input unchanged if it isn't a date.
 */
export function formatRelativeAndAbsolute(iso: string, locale: string, now: number = Date.now()): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return iso;
  const absolute = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(time);
  const seconds = Math.round((time - now) / 1000);
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60],
  ];
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const [unit, size] = units.find(([, s]) => Math.abs(seconds) >= s) ?? ['second', 1];
  return `${rtf.format(Math.round(seconds / size), unit)} · ${absolute}`;
}
