import { describe, it, expect, vi, type Mock } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import { useHandlerHarness } from './handlers.helpers';

const { h, send, gitReturns } = useHandlerHarness();

describe('log handlers', () => {
  it('getStats answers a failed read with null instead of no reply, so the webview stops waiting', async () => {
    (h.gitProxy as Record<string, Mock>).stats.mockRejectedValueOnce(new Error('boom'));
    await send({ type: 'getStats', payload: { requestId: 's1' } });
    expect(h.posted.find(m => m.type === 'statsData')?.payload).toEqual({ requestId: 's1', stats: null });
  });

  it('revealCommitInGraph gives way to a log request made while it resolves the hash', async () => {
    let resolveFound!: (c: unknown) => void;
    (h.gitProxy as Record<string, Mock>).searchByHash.mockReturnValueOnce(new Promise(r => { resolveFound = r; }));
    gitReturns('stashList', []);
    const reveal = send({ type: 'revealCommitInGraph', payload: { hash: 'abc1234' } });
    // A Clear filter / refresh asks for the normal log meanwhile.
    h.ctx.sequences.log.issue();
    resolveFound({ hash: 'abc1234' });
    await reveal;
    expect(h.posted.filter(m => m.type === 'logData')).toEqual([]);
    expect(h.git.logPinnedCommit).toBeUndefined();
  });
});
