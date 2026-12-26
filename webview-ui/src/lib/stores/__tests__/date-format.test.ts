import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { dateFormatStore } from '../date-format.svelte';

const DATE = new Date(2026, 9, 31, 19, 2, 5).toISOString();

describe('dateFormatStore', () => {
  beforeEach(() => {
    dateFormatStore.set({ type: 'absolute', pattern: '', locale: '' });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('drops an invalid locale', () => {
    dateFormatStore.set({ type: 'absolute', pattern: '', locale: 'not a locale!!' });
    expect(dateFormatStore.locale).toBeUndefined();
  });

  it("short() follows the type and pattern, an empty one being the locale's format", () => {
    dateFormatStore.set({ type: 'absolute', pattern: '', locale: 'en-CA' });
    expect(dateFormatStore.short(DATE)).toContain('2026-10-31');

    dateFormatStore.set({ type: 'absolute', pattern: 'DD.MM.YYYY', locale: '' });
    expect(dateFormatStore.short(DATE)).toBe('31.10.2026');

    dateFormatStore.set({ type: 'relative', pattern: '', locale: 'en' });
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    expect(dateFormatStore.short(fiveMinAgo)).toBe('5 minutes ago');

    // Relative ignores the custom pattern.
    dateFormatStore.set({ type: 'relative', pattern: 'YYYY', locale: 'en' });
    expect(dateFormatStore.short(fiveMinAgo)).toBe('5 minutes ago');
  });

  it('long() uses the locale long format regardless of type', () => {
    dateFormatStore.set({ type: 'relative', pattern: '', locale: 'en-US' });
    expect(dateFormatStore.long(DATE)).toContain('October 31, 2026');
  });

  it('tooltip() shows the complement of the column', () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    dateFormatStore.set({ type: 'relative', pattern: '', locale: 'en-US' });
    expect(dateFormatStore.tooltip(fiveMinAgo)).toBe(dateFormatStore.long(fiveMinAgo));

    dateFormatStore.set({ type: 'absolute', pattern: '', locale: 'en-US' });
    expect(dateFormatStore.tooltip(fiveMinAgo)).toBe(`5 minutes ago · ${dateFormatStore.long(fiveMinAgo)}`);
  });

  it('longWithRelative() puts the relative time after the full date, whatever the type', () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    for (const type of ['absolute', 'relative'] as const) {
      dateFormatStore.set({ type, pattern: '', locale: 'en-US' });
      expect(dateFormatStore.longWithRelative(fiveMinAgo)).toBe(`${dateFormatStore.long(fiveMinAgo)} (5 minutes ago)`);
    }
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
