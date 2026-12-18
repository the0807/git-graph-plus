import { describe, it, expect, beforeEach, vi } from 'vitest';
import { defaultsStore } from '../defaults.svelte';
import { DEFAULT_MODAL_DEFAULTS } from '../../defaults-shape';

describe('defaultsStore', () => {
  beforeEach(() => {
    defaultsStore.set(undefined); // reset to hardcoded defaults
  });

  it('starts at the hardcoded defaults', async () => {
    vi.resetModules();
    const fresh = await import('../defaults.svelte');
    expect(fresh.defaultsStore.current).toEqual(DEFAULT_MODAL_DEFAULTS);
  });

  it('set() normalizes and stores the resolved defaults', () => {
    defaultsStore.set({ push: { force: 'with-lease' } });
    expect(defaultsStore.current.push.force).toBe('with-lease');
    // Unspecified fields still come from the fallbacks.
    expect(defaultsStore.current.push.setUpstream).toBe(true);
  });

  it('set() with junk falls back entirely to the defaults', () => {
    defaultsStore.set({ push: { force: 'with-lease' } });
    defaultsStore.set('not an object');
    expect(defaultsStore.current).toEqual(DEFAULT_MODAL_DEFAULTS);
  });
});
