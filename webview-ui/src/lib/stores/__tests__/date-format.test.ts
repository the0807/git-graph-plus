import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { dateFormatStore } from '../date-format.svelte';

const DATE = new Date(2026, 9, 31, 19, 2, 5).toISOString();

describe('dateFormatStore', () => {
  beforeEach(() => {
    dateFormatStore.set({ type: 'absolute', pattern: '', locale: '', source: 'author' });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('drops an invalid locale', () => {
    dateFormatStore.set({ type: 'absolute', pattern: '', locale: 'not a locale!!', source: 'author' });
    expect(dateFormatStore.locale).toBeUndefined();
  });

  it("short() follows the type and pattern, an empty one being the locale's format", () => {
    dateFormatStore.set({ type: 'absolute', pattern: '', locale: 'en-CA', source: 'author' });
    expect(dateFormatStore.short(DATE)).toContain('2026-10-31');

    dateFormatStore.set({ type: 'absolute', pattern: 'DD.MM.YYYY', locale: '', source: 'author' });
    expect(dateFormatStore.short(DATE)).toBe('31.10.2026');

    dateFormatStore.set({ type: 'relative', pattern: '', locale: 'en', source: 'author' });
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    expect(dateFormatStore.short(fiveMinAgo)).toBe('5m ago');

    // Relative ignores the custom pattern.
    dateFormatStore.set({ type: 'relative', pattern: 'YYYY', locale: 'en', source: 'author' });
    expect(dateFormatStore.short(fiveMinAgo)).toBe('5m ago');
  });

  it('long() uses the locale long format regardless of type', () => {
    dateFormatStore.set({ type: 'relative', pattern: '', locale: 'en-US', source: 'author' });
    expect(dateFormatStore.long(DATE)).toContain('October 31, 2026');
  });

  it('tooltip() shows the complement of the column', () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    dateFormatStore.set({ type: 'relative', pattern: '', locale: 'en-US', source: 'author' });
    expect(dateFormatStore.tooltip(fiveMinAgo)).toBe(dateFormatStore.long(fiveMinAgo));

    dateFormatStore.set({ type: 'absolute', pattern: '', locale: 'en-US', source: 'author' });
    expect(dateFormatStore.tooltip(fiveMinAgo)).toBe(`5m ago · ${dateFormatStore.long(fiveMinAgo)}`);
  });

  it('relativeAndLong() puts the relative time before the full date, whatever the type', () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    for (const type of ['absolute', 'relative'] as const) {
      dateFormatStore.set({ type, pattern: '', locale: 'en-US', source: 'author' });
      expect(dateFormatStore.relativeAndLong(fiveMinAgo)).toBe(`5m ago · ${dateFormatStore.long(fiveMinAgo)}`);
    }
  });

  it('commitDate() and pick() follow the source', () => {
    const commit = { author: { date: '2026-01-01T00:00:00Z' }, committer: { date: '2026-02-02T00:00:00Z' } };
    const dates = () => [dateFormatStore.commitDate(commit), dateFormatStore.pick('a', 'c')];
    expect(dates()).toEqual(['2026-01-01T00:00:00Z', 'a']);
    dateFormatStore.set({ type: 'absolute', pattern: '', locale: '', source: 'committer' });
    expect(dates()).toEqual(['2026-02-02T00:00:00Z', 'c']);
  });

  it('startClock() advances now and the disposer stops it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1));
    dateFormatStore.now = 0;
    const stop = dateFormatStore.startClock();
    vi.advanceTimersByTime(30_000);
    expect(dateFormatStore.now).toBe(new Date(2026, 0, 1).getTime() + 30_000);
    stop();
    const frozen = dateFormatStore.now;
    vi.advanceTimersByTime(60_000);
    expect(dateFormatStore.now).toBe(frozen);
  });
});
