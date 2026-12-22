import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { REQUEST_MS, WaitingRequests } from '../panel-requests';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('WaitingRequests', () => {
  it('gives what was asked for to the panel opened for that repository, once', () => {
    const waiting = new WaitingRequests();
    waiting.for('/r').modal = { modal: 'fetch' };
    waiting.for('/r').reveal = { hash: 'abc' };
    expect(waiting.claim('/r')).toMatchObject({ modal: { modal: 'fetch' }, reveal: { hash: 'abc' }, conflicts: false });
    expect(waiting.claim('/r')).toMatchObject({ modal: null, reveal: null });
  });

  it('keeps it from a panel of another repository', () => {
    const waiting = new WaitingRequests();
    waiting.for('/r').modal = { modal: 'fetch' };
    expect(waiting.claim('/other').modal).toBeNull();
    expect(waiting.claim('/r').modal).toEqual({ modal: 'fetch' });
  });

  it('drops it when the panel takes too long to open', () => {
    const waiting = new WaitingRequests();
    waiting.for('/r').modal = { modal: 'fetch' };
    vi.advanceTimersByTime(REQUEST_MS + 1);
    expect(waiting.claim('/r').modal).toBeNull();
  });
});
