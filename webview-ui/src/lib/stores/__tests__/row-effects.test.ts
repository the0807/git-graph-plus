import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RowEffect } from '../row-effects.svelte';

const MS = 1000;
let effect: RowEffect;

beforeEach(() => {
  vi.useFakeTimers();
  effect = new RowEffect(MS);
});
afterEach(() => { vi.useRealTimers(); });

describe('RowEffect', () => {
  it('ends each row by its own time, and lets one that still has it go on', () => {
    effect.show(['a']);
    vi.advanceTimersByTime(MS / 2);
    effect.show(['a', 'b']);
    expect([...effect.hashes]).toEqual(['a', 'b']);
    vi.advanceTimersByTime(MS / 2);
    expect([...effect.hashes]).toEqual(['b']);
    vi.advanceTimersByTime(MS / 2);
    expect(effect.hashes.size).toBe(0);
  });

  it('takes a row again once it is done', () => {
    effect.show(['a']);
    vi.advanceTimersByTime(MS);
    effect.show(['a']);
    expect(effect.hashes.has('a')).toBe(true);
  });
});
