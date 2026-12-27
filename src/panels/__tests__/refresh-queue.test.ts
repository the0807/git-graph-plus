import { describe, it, expect } from 'vitest';
import { RefreshQueue } from '../refresh-queue';

describe('RefreshQueue', () => {
  it('starts a refresh when none runs, and queues nothing after it', () => {
    const q = new RefreshQueue();
    expect(q.tryStart('status')).toBe(true);
    expect(q.finish()).toBeNull();
    expect(q.tryStart('full')).toBe(true);
  });

  it('merges refreshes asked for while one runs into one pass, full winning over status', () => {
    const q = new RefreshQueue();
    q.tryStart('status');
    expect(q.tryStart('full')).toBe(false);
    expect(q.tryStart('status')).toBe(false);
    expect(q.finish()).toEqual({ scope: 'full', showHead: undefined });
  });

  it('keeps a status-only pass status', () => {
    const q = new RefreshQueue();
    q.tryStart('full');
    q.tryStart('status');
    expect(q.finish()).toEqual({ scope: 'status', showHead: undefined });
  });

  it('scrolls to HEAD when one merged refresh asks for that and another for a tint', () => {
    for (const order of [['scroll', 'tint'], ['tint', 'scroll']] as const) {
      const q = new RefreshQueue();
      q.tryStart('full');
      for (const show of order) q.tryStart('full', show);
      expect(q.finish()?.showHead).toBe('scroll');
    }
  });

  it('keeps a request to show HEAD from any merged refresh', () => {
    const q = new RefreshQueue();
    q.tryStart('full');
    q.tryStart('full', 'scroll');
    q.tryStart('status');
    expect(q.finish()).toEqual({ scope: 'full', showHead: 'scroll' });
  });

  it('starts afresh after the queued pass is taken', () => {
    const q = new RefreshQueue();
    q.tryStart('full');
    q.tryStart('full', 'scroll');
    q.finish();
    expect(q.tryStart('status')).toBe(true);
    expect(q.finish()).toBeNull();
  });
});
