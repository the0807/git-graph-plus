import { describe, it, expect, vi, afterEach } from 'vitest';
import { runInBackground } from '../background';

describe('runInBackground', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('logs a rejection instead of leaving it unhandled', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    runInBackground(Promise.reject(new Error('boom')), 'refresh');
    await new Promise(r => setTimeout(r, 0));
    expect(warn).toHaveBeenCalledWith('Git Graph+: refresh failed:', 'boom');
  });

  it('accepts no work (an optional call that did not run)', () => {
    expect(() => runInBackground(undefined, 'refresh')).not.toThrow();
  });
});
