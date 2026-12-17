import { describe, it, expect } from 'vitest';
import { RefreshQueue } from '../refresh-queue';

describe('RefreshQueue', () => {
  it('starts a refresh when none runs, and queues nothing after it', () => {
    const q = new RefreshQueue();
    expect(q.tryStart('status', false)).toBe(true);
    expect(q.finish()).toBeNull();
    expect(q.tryStart('full', false)).toBe(true);
  });

  it('merges refreshes asked for while one runs into one pass, full winning over status', () => {
    const q = new RefreshQueue();
    q.tryStart('status', false);
    expect(q.tryStart('full', false)).toBe(false);
    expect(q.tryStart('status', false)).toBe(false);
    expect(q.finish()).toEqual({ scope: 'full', revealHead: false });
  });

  it('keeps a status-only pass status', () => {
    const q = new RefreshQueue();
    q.tryStart('full', false);
    q.tryStart('status', false);
    expect(q.finish()).toEqual({ scope: 'status', revealHead: false });
  });

  it('keeps a request to reveal HEAD from any merged refresh', () => {
    const q = new RefreshQueue();
    q.tryStart('full', false);
    q.tryStart('full', true);
    q.tryStart('status', false);
    expect(q.finish()).toEqual({ scope: 'full', revealHead: true });
  });

  it('starts afresh after the queued pass is taken', () => {
    const q = new RefreshQueue();
    q.tryStart('full', false);
    q.tryStart('full', true);
    q.finish();
    expect(q.tryStart('status', false)).toBe(true);
    expect(q.finish()).toBeNull();
  });
});
