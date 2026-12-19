export interface AuthorStat { author: string; email: string; count: number }
export interface HourStat { weekday: number; hour: number; count: number }
/** How far back the statistics look. */
export const STATS_PERIODS = ['month', 'year', 'all'] as const;
export type StatsPeriod = typeof STATS_PERIODS[number];

/** The `git log` argument that limits a walk to `period`, if it has a limit.
 *  Git goes by the committer date here, so it can stop at older history. */
export function periodArgs(period: StatsPeriod): string[] {
  return period === 'all' ? [] : [`--since=1.${period}.ago`];
}

export interface RepoStats { byAuthor: AuthorStat[]; byWeekdayHour: HourStat[] }

/**
 * Bin an ISO-8601 timestamp (`%aI` from `git log`) by the *author's* local
 * weekday and hour, not the host's. `new Date(iso).getDay()/getHours()` would
 * convert into the machine's timezone — a 10am Seoul commit would land in
 * "evening" for someone running the extension in San Francisco. The ISO string
 * already encodes the wall-clock time and offset, so the easy fix is to parse
 * the date components directly.
 */
export function binCommitTime(iso: string): { weekday: number; hour: number } | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const [, y, mo, day, h] = m;
  const year = parseInt(y, 10);
  const month = parseInt(mo, 10);
  const date = parseInt(day, 10);
  const hour = parseInt(h, 10);
  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(date) || Number.isNaN(hour)) return null;
  // Day-of-week is independent of timezone if we treat the components as UTC,
  // because the same calendar date (Y/M/D in the author's zone) always has the
  // same day-of-week regardless of the offset.
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
  return { weekday, hour };
}

/**
 * Group `git log --format=%aN%x00%aE%x00%aI` lines by author (most commits
 * first, in the order `git shortlog -sne` uses) and by weekday/hour.
 */
export function aggregateStats(raw: string): RepoStats {
  const authors = new Map<string, AuthorStat>();
  const grid = new Map<number, number>();
  for (const line of raw.split('\n')) {
    const [author, email, date] = line.split('\0');
    if (date === undefined) continue;
    const key = `${author}\0${email}`;
    const stat = authors.get(key);
    if (stat) stat.count++;
    else authors.set(key, { author, email, count: 1 });
    const bin = binCommitTime(date.trim());
    if (bin) grid.set(bin.weekday * 24 + bin.hour, (grid.get(bin.weekday * 24 + bin.hour) ?? 0) + 1);
  }
  const byAuthor = [...authors.values()].sort((a, b) =>
    b.count - a.count || compare(a.author, b.author) || compare(a.email, b.email));
  const byWeekdayHour = [...grid].map(([cell, count]) => ({ weekday: Math.floor(cell / 24), hour: cell % 24, count }));
  return { byAuthor, byWeekdayHour };
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
