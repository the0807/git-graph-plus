import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { requestGrammar } from '../grammar-request';

function reply(requestId: string, languageId: string, registrations: unknown) {
  window.dispatchEvent(new MessageEvent('message', { data: { type: 'grammarData', payload: { requestId, languageId, registrations } } }));
}

function lastRequest(): { requestId: string; languageId: string } {
  const posted = globalThis.__postedMessages.at(-1)?.data as { type: string; payload: { requestId: string; languageId: string } };
  expect(posted.type).toBe('getGrammar');
  return posted.payload;
}

describe('requestGrammar', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resolves with the registrations of the matching reply', async () => {
    const p = requestGrammar('lua');
    const { requestId, languageId } = lastRequest();
    expect(languageId).toBe('lua');
    reply(requestId + '-other', 'lua', [{ name: 'other' }]);
    reply(requestId, 'lua', [{ name: 'lua', scopeName: 'source.lua' }]);
    await expect(p).resolves.toEqual([{ name: 'lua', scopeName: 'source.lua' }]);
  });

  it('resolves null when the extension has no grammar, and rejects when it never answers', async () => {
    const a = requestGrammar('nope');
    reply(lastRequest().requestId, 'nope', null);
    await expect(a).resolves.toBeNull();

    const b = requestGrammar('slow');
    vi.advanceTimersByTime(15_000);
    await expect(b).rejects.toThrow('timed out');
  });
});
