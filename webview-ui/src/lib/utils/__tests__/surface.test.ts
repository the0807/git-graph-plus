import { describe, it, expect, vi, afterEach } from 'vitest';
import { surfaceFailure, afterTick } from '../surface';
import { settle } from '../../../__tests__/host-reply';

afterEach(() => { vi.restoreAllMocks(); });

describe('surfaceFailure', () => {
  it('rethrows a rejection as an uncaught error', async () => {
    const thrown: unknown[] = [];
    vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((cb) => {
      try { cb(); } catch (err) { thrown.push(err); }
    });
    const err = new Error('boom');
    surfaceFailure(Promise.reject(err));
    await settle();
    expect(thrown).toEqual([err]);
  });

  it('does nothing for a promise that resolves', async () => {
    const spy = vi.spyOn(globalThis, 'queueMicrotask');
    surfaceFailure(Promise.resolve(1));
    await settle();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('afterTick', () => {
  it('calls the function after the current tick, not at once', async () => {
    const fn = vi.fn();
    afterTick(fn);
    expect(fn).not.toHaveBeenCalled();
    await settle();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
