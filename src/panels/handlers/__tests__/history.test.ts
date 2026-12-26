import { describe, it, expect, vi } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import { commit } from '../../../git/__tests__/commit-fixture';
import { useHandlerHarness } from './handlers.helpers';

const { h, send, gitReturns } = useHandlerHarness();

describe('history handlers', () => {
  it('answer a search, also when it failed, so the search box stops waiting', async () => {
    gitReturns('searchHistory', { hashes: ['a'], truncated: true, pathsSkipped: false });
    await send({ type: 'searchHistory', payload: { requestId: 'r1', query: 'x' } });
    h.gitProxy.searchHistory.mockRejectedValueOnce(new Error('boom'));
    await send({ type: 'searchHistory', payload: { requestId: 'r2', query: 'x' } });
    expect(h.posted.map(m => 'payload' in m && m.payload)).toEqual([
      { requestId: 'r1', hashes: ['a'], truncated: true, pathsSkipped: false },
      { requestId: 'r2', hashes: [], truncated: false, pathsSkipped: false, failed: true },
    ]);
  });

  it("list a file's commits as rows without lines, keeping the real parents and its path in each", async () => {
    gitReturns('fileHistory', { hashes: ['a'], truncated: false, paths: { a: 'old.txt' } });
    gitReturns('listCommits', { commits: [commit('b', ['a']), commit('a', ['gone'])], onHead: ['a'] });
    await send({ type: 'getFileHistory', payload: { path: 'new.txt', from: 'c' } });
    expect(h.git.fileHistory).toHaveBeenCalledWith('new.txt', 'c');
    const { payload } = h.posted.find(m => m.type === 'logData')!;
    expect(payload).toMatchObject({
      hasMore: false, paths: [], links: [], commits: [{ parents: ['a'] }, { parents: ['gone'] }],
      slice: { kind: 'file', path: 'new.txt', truncated: false, paths: { a: 'old.txt' }, onHead: ['a'] },
    });
    expect(payload).not.toHaveProperty('currentLimit');
  });

  it('give way to a log request made while they read', async () => {
    let answer!: (found: unknown) => void;
    h.gitProxy.fileHistory.mockReturnValueOnce(new Promise(r => { answer = r; }));
    const read = send({ type: 'getFileHistory', payload: { path: 'a' } });
    h.ctx.sequences.log.issue();
    answer({ hashes: ['a'], truncated: false, paths: {} });
    await read;
    expect(h.posted).toEqual([]);
    expect(h.git.listCommits).toBeUndefined();
  });
});
