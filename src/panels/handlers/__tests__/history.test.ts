import { describe, it, expect, vi } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import { useHandlerHarness } from './handlers.helpers';

const { h, send, gitReturns } = useHandlerHarness();

describe('history handlers', () => {
  it('answer a search, also when it failed, so the search box stops waiting', async () => {
    gitReturns('searchHistory', { hashes: ['a'], truncated: true });
    await send({ type: 'searchHistory', payload: { requestId: 'r1', query: 'x' } });
    h.gitProxy.searchHistory.mockRejectedValueOnce(new Error('boom'));
    await send({ type: 'searchHistory', payload: { requestId: 'r2', query: 'x' } });
    expect(h.posted.map(m => 'payload' in m && m.payload)).toEqual([
      { requestId: 'r1', hashes: ['a'], truncated: true },
      { requestId: 'r2', hashes: [], truncated: false, failed: true },
    ]);
  });

  it("answer with a file's commits, also when reading them failed", async () => {
    const found = { hashes: ['a'], truncated: false, paths: { a: 'old.txt' } };
    gitReturns('fileHistory', found);
    await send({ type: 'getFileHistory', payload: { requestId: 'r1', path: 'new.txt', from: 'c' } });
    expect(h.git.fileHistory).toHaveBeenCalledWith('new.txt', 'c');
    h.gitProxy.fileHistory.mockRejectedValueOnce(new Error('boom'));
    await expect(send({ type: 'getFileHistory', payload: { requestId: 'r2', path: 'x' } })).rejects.toThrow('boom');
    expect(h.posted).toEqual([
      { type: 'fileHistoryData', payload: { requestId: 'r1', ...found } },
      { type: 'fileHistoryData', payload: { requestId: 'r2', hashes: [], paths: {}, truncated: false, failed: true } },
    ]);
  });
});
