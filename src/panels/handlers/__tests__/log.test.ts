import { describe, it, expect, vi, type Mock } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import { useHandlerHarness } from './handlers.helpers';
import { SequenceGuard } from '../../../utils/sequence-guard';

const { h, send } = useHandlerHarness();

describe('log handlers', () => {
  it('getStats answers a failed read with null instead of no reply, so the webview stops waiting', async () => {
    (h.gitProxy as Record<string, Mock>).stats.mockRejectedValueOnce(new Error('boom'));
    const ctx = h.ctx as unknown as { sequences: Record<string, SequenceGuard> };
    ctx.sequences.stats = new SequenceGuard();
    await send({ type: 'getStats', payload: { requestId: 's1' } });
    expect(h.posted.find(m => m.type === 'statsData')?.payload).toEqual({ requestId: 's1', stats: null });
  });
});
