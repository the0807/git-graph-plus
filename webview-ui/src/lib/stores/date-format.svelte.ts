import {
  formatLocaleDate,
  formatLongDate,
  formatPatternDate,
  formatRelativeDate,
  dateWidthSamples,
  relativeWidthSamples,
  resolveLocale,
  type DateType,
} from '../utils/date-format';
import type { Commit, DateFormatSettings, DateSource } from '../types';

/** Relative times are re-rendered on this interval so "5m ago" ages. */
const TICK_MS = 30_000;

/**
 * Mirrors `gitGraphPlus.dateType`, `dateSource`, `dateFormatPattern` and
 * `dateLocale` (issues #125, #147). `short()` drives the graph's date column;
 * `long()` is the full date used by tooltips, hover cards and commit details.
 */
class DateFormatStore {
  type = $state<DateType>('absolute');
  source = $state<DateSource>('author');
  /** For absolute dates; empty = the locale's own format. */
  pattern = $state('');
  locale = $state<string | undefined>(undefined);
  /** Clock read by relative formatting; ticking makes those labels reactive. */
  now = $state(Date.now());
  private timer: ReturnType<typeof setInterval> | null = null;

  set(settings: DateFormatSettings): void {
    this.type = settings.type;
    this.source = settings.source;
    this.pattern = settings.pattern;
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

  /** The one of a commit's two dates to show where there is room for one. */
  pick(authorDate: string, committerDate: string): string {
    return this.source === 'committer' ? committerDate : authorDate;
  }

  commitDate({ author, committer }: { author: Pick<Commit['author'], 'date'>; committer: Pick<Commit['committer'], 'date'> }): string {
    return this.pick(author.date, committer.date);
  }

  short(dateStr: string): string {
    if (this.type === 'relative') return this.relative(dateStr);
    return this.pattern
      ? formatPatternDate(dateStr, this.pattern, this.locale)
      : formatLocaleDate(dateStr, this.locale);
  }

  /**
   * Hover text for the date column: the complement of what the column shows.
   * Relative column -> full date; absolute column -> relative time plus the
   * full date (a custom pattern may omit parts of it).
   */
  tooltip(dateStr: string): string {
    return this.type === 'relative' ? this.long(dateStr) : this.relativeAndLong(dateStr);
  }

  /** Widest-case strings for the current settings (to size the date column). */
  widthSamples(): string[] {
    return dateWidthSamples(this.type, this.pattern, this.locale);
  }

  /** The same for `relative()`. */
  relativeWidthSamples(): string[] {
    return relativeWidthSamples(this.locale);
  }

  long(dateStr: string): string {
    return formatLongDate(dateStr, this.locale);
  }

  /** Both, as everywhere they are shown together: `3d ago · <full date>`. */
  relativeAndLong(dateStr: string): string {
    const long = this.long(dateStr);
    const relative = this.relative(dateStr);
    // Text that isn't a date comes back as it is from both.
    return relative === long ? long : `${relative} · ${long}`;
  }

  relative(dateStr: string): string {
    // Reading `now` subscribes to the tick; the current time keeps the label
    // exact for data that arrived between ticks.
    return formatRelativeDate(dateStr, this.locale, Math.max(this.now, Date.now()));
  }
}

export const dateFormatStore = new DateFormatStore();
