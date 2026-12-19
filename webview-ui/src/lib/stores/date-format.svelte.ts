import {
  DEFAULT_DATE_PATTERN,
  formatLocaleDate,
  formatLongDate,
  formatPatternDate,
  formatRelativeDate,
  dateWidthSamples,
  relativeWidthSamples,
  resolveLocale,
  type DateFormat,
  type DateType,
} from '../utils/date-format';

/** Relative times are re-rendered on this interval so "5 minutes ago" ages. */
const TICK_MS = 30_000;

/**
 * Mirrors `gitGraphPlus.dateType`, `dateFormat`, `dateFormatPattern` and
 * `dateLocale` (issue #125). `short()` drives the graph's date column;
 * `long()` is the full date used by tooltips, hover cards and commit details.
 */
class DateFormatStore {
  type = $state<DateType>('absolute');
  format = $state<DateFormat>('default');
  pattern = $state(DEFAULT_DATE_PATTERN);
  locale = $state<string | undefined>(undefined);
  /** Clock read by relative formatting; ticking makes those labels reactive. */
  now = $state(Date.now());
  private timer: ReturnType<typeof setInterval> | null = null;

  set(settings: { type: DateType; format: DateFormat; pattern: string; locale: string }): void {
    this.type = settings.type;
    this.format = settings.format;
    this.pattern = settings.pattern || DEFAULT_DATE_PATTERN;
    this.locale = resolveLocale(settings.locale);
    this.now = Date.now();
  }

  /** Starts the relative-time clock; returns a disposer. */
  startClock(): () => void {
    if (!this.timer) this.timer = setInterval(() => { this.now = Date.now(); }, TICK_MS);
    return () => {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    };
  }

  short(dateStr: string): string {
    if (this.type === 'relative') return this.relative(dateStr);
    return this.format === 'custom'
      ? formatPatternDate(dateStr, this.pattern, this.locale)
      : formatLocaleDate(dateStr, this.locale);
  }

  /**
   * Hover text for the date column: the complement of what the column shows.
   * Relative column -> full date; absolute column -> relative time plus the
   * full date (a custom pattern may omit parts of it).
   */
  tooltip(dateStr: string): string {
    const long = this.long(dateStr);
    if (this.type === 'relative') return long;
    const relative = this.relative(dateStr);
    return relative === long ? long : `${relative} · ${long}`;
  }

  /** Widest-case strings for the current settings (to size the date column). */
  widthSamples(): string[] {
    return dateWidthSamples(this.type, this.format, this.pattern, this.locale);
  }

  /** The same for `relative()` in the given style. */
  relativeWidthSamples(style: Intl.RelativeTimeFormatStyle): string[] {
    return relativeWidthSamples(this.locale, style);
  }

  long(dateStr: string): string {
    return formatLongDate(dateStr, this.locale);
  }

  /** The commit details date: the full date with the relative time after it. */
  longWithRelative(dateStr: string): string {
    const long = this.long(dateStr);
    const relative = this.relative(dateStr);
    return relative === long ? long : `${long} (${relative})`;
  }

  relative(dateStr: string, style: Intl.RelativeTimeFormatStyle = 'long'): string {
    // Reading `now` subscribes to the tick; the current time keeps the label
    // exact for data that arrived between ticks.
    return formatRelativeDate(dateStr, this.locale, Math.max(this.now, Date.now()), style);
  }
}

export const dateFormatStore = new DateFormatStore();
