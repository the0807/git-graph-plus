import { describe, it, expect } from 'vitest';
import { aggregateStats, binCommitTime } from '../git-stats';

describe('binCommitTime', () => {
  it("uses the author's wall-clock hour, not the host's", () => {
    // %aI emits "YYYY-MM-DDTHH:mm:ss+HH:MM". A 10am commit in +09:00 must
    // bin to hour 10 whether the host is in UTC, JST, or PST.
    expect(binCommitTime('2024-01-15T10:30:00+09:00')).toEqual({ weekday: 1, hour: 10 });
    // 10am UTC binned the same way (Date.UTC trick gives consistent weekday).
    expect(binCommitTime('2024-01-15T10:30:00Z')).toEqual({ weekday: 1, hour: 10 });
    // 22:00 in PST (-08:00) — should bin to hour 22, not the converted hour.
    expect(binCommitTime('2024-01-15T22:30:00-08:00')).toEqual({ weekday: 1, hour: 22 });
  });

  it('computes day-of-week from the calendar date', () => {
    // 2024-01-01 is a Monday (weekday=1). Independent of timezone.
    expect(binCommitTime('2024-01-01T00:00:00+00:00')?.weekday).toBe(1);
    // 2024-01-07 is a Sunday (weekday=0).
    expect(binCommitTime('2024-01-07T12:00:00+00:00')?.weekday).toBe(0);
  });

  it('returns null on malformed input', () => {
    expect(binCommitTime('garbage')).toBeNull();
    expect(binCommitTime('')).toBeNull();
  });
});

describe('aggregateStats', () => {
  const line = (name: string, email: string, date: string) => `${name}\0${email}\0${date}`;

  it('counts commits per author, most first, ties by name', () => {
    const raw = [
      line('Bob', 'b@x', '2024-01-15T10:00:00+09:00'),
      line('Alice', 'a@x', '2024-01-15T10:00:00+09:00'),
      line('Carol', 'c@x', '2024-01-15T10:00:00+09:00'),
      line('Carol', 'c@x', '2024-01-15T10:00:00+09:00'),
    ].join('\n');
    expect(aggregateStats(raw).byAuthor).toEqual([
      { author: 'Carol', email: 'c@x', count: 2 },
      { author: 'Alice', email: 'a@x', count: 1 },
      { author: 'Bob', email: 'b@x', count: 1 },
    ]);
  });

  it('keeps one name with two emails apart, as shortlog -e does', () => {
    const raw = [line('Al', 'a@home', '2024-01-15T10:00:00Z'), line('Al', 'a@work', '2024-01-15T10:00:00Z')].join('\n');
    expect(aggregateStats(raw).byAuthor.map(a => a.email)).toEqual(['a@home', 'a@work']);
  });

  it("bins each commit by the author's weekday and hour", () => {
    const raw = [
      line('A', 'a@x', '2024-01-15T10:30:00+09:00'),
      line('B', 'b@x', '2024-01-15T10:59:00-08:00'),
      line('A', 'a@x', '2024-01-07T23:00:00+00:00'),
    ].join('\n');
    expect(aggregateStats(raw).byWeekdayHour).toEqual(expect.arrayContaining([
      { weekday: 1, hour: 10, count: 2 },
      { weekday: 0, hour: 23, count: 1 },
    ]));
    expect(aggregateStats(raw).byWeekdayHour).toHaveLength(2);
  });

  it('returns nothing for an empty history', () => {
    expect(aggregateStats('')).toEqual({ byAuthor: [], byWeekdayHour: [] });
  });
});
