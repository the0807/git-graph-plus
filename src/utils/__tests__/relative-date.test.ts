import { describe, it, expect } from 'vitest';
import { formatRelativeAndAbsolute, formatRelativeDate } from '../relative-date';

const NOW = Date.parse('2024-01-18T10:00:00Z');

describe('formatRelativeAndAbsolute', () => {
  it('joins a relative time and an absolute date', () => {
    const out = formatRelativeAndAbsolute('2024-01-15T10:00:00Z', 'en', NOW);
    expect(out.startsWith('3 days ago · ')).toBe(true);
    expect(out).toContain('2024');
  });

  it('uses the given locale', () => {
    expect(formatRelativeAndAbsolute('2024-01-15T10:00:00Z', 'ko', NOW).startsWith('3일 전 · ')).toBe(true);
  });

  it('picks the largest fitting unit', () => {
    expect(formatRelativeAndAbsolute('2024-01-18T07:00:00Z', 'en', NOW).startsWith('3 hours ago')).toBe(true);
    expect(formatRelativeAndAbsolute('2021-01-17T10:00:00Z', 'en', NOW).startsWith('3 years ago')).toBe(true);
  });

  it('returns non-dates unchanged', () => {
    expect(formatRelativeAndAbsolute('not a date', 'en', NOW)).toBe('not a date');
  });
});

describe('formatRelativeDate', () => {
  it('counts whole units, as the sidebar and the graph both show it', () => {
    // 2 days 23 hours ago is still "2 days ago", not rounded up to 3.
    expect(formatRelativeDate('2024-01-15T11:00:00Z', 'en', NOW)).toBe('2 days ago');
    expect(formatRelativeAndAbsolute('2024-01-15T11:00:00Z', 'en', NOW).startsWith('2 days ago · ')).toBe(true);
  });
});
