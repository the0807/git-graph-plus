import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AWAY_MS, PanelAttention } from '../panel-attention';

describe('PanelAttention', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('lets a change wait only once the tab was hidden for a while, and gives them as one', () => {
    const attention = new PanelAttention(true);
    vi.advanceTimersByTime(AWAY_MS * 2);
    expect(attention.defer('refs')).toBe(false);
    attention.onVisibility(false);
    vi.advanceTimersByTime(AWAY_MS - 1);
    // Still hidden: it doesn't start to count again.
    attention.onVisibility(false);
    expect(attention.defer('refs')).toBe(false);
    vi.advanceTimersByTime(1);
    expect([attention.defer('status'), attention.defer('operation'), attention.defer('status')]).toEqual([true, true, true]);
    expect(attention.onVisibility(true)).toBe('operation');
    expect(attention.onVisibility(true)).toBeNull();
    expect(attention.defer('refs')).toBe(false);
  });

  it('counts for a tab that was never shown, and forgets what another repository missed', () => {
    const attention = new PanelAttention(false);
    vi.advanceTimersByTime(AWAY_MS);
    expect(attention.defer('unknown')).toBe(true);
    expect(attention.defer('operation')).toBe(true);
    expect(attention.onVisibility(true)).toBe('unknown');
    attention.onVisibility(false);
    vi.advanceTimersByTime(AWAY_MS);
    attention.defer('refs');
    attention.reset();
    expect(attention.onVisibility(true)).toBeNull();
  });

  it('tells when the user was in another app for a while', () => {
    const attention = new PanelAttention(true);
    attention.onWindowFocus(false);
    vi.advanceTimersByTime(AWAY_MS - 1);
    expect([attention.away, attention.onWindowFocus(true)]).toEqual([false, false]);
    attention.onWindowFocus(false);
    vi.advanceTimersByTime(AWAY_MS);
    expect([attention.away, attention.onWindowFocus(true), attention.away]).toEqual([true, true, false]);
  });
});
