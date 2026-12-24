import { describe, it, expect, vi } from 'vitest';

describe('getHighlighter', () => {
  it('tries again after a failed start instead of failing until the webview reloads', async () => {
    vi.resetModules();
    const ready = {};
    vi.doMock('shiki', async orig => ({
      ...(await orig<typeof import('shiki')>()),
      createHighlighterCore: vi.fn().mockRejectedValueOnce(new Error('no wasm')).mockResolvedValue(ready),
    }));
    try {
      const fresh = await import('../highlighter');
      await expect(fresh.getHighlighter()).rejects.toThrow('no wasm');
      expect(await fresh.getHighlighter()).toBe(ready);
    } finally {
      vi.doUnmock('shiki');
      vi.resetModules();
    }
  });
});
