import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { requestFromHost, HostRequestTimeout, onHostMessage } from '../host-request';

// Untyped on purpose: these tests check the request matching itself, with
// partial and foreign replies the protocol types would reject.
function reply(type: string, payload: unknown) {
  window.dispatchEvent(new MessageEvent('message', { data: { type, payload } }));
}

function lastRequestId(): string {
  return (globalThis.__postedMessages.at(-1)?.data as { payload: { requestId: string } }).payload.requestId;
}

describe('requestFromHost', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('posts the built message and resolves with the matching reply', async () => {
    const req = requestFromHost('resetImpact', requestId => ({ type: 'getResetImpact', payload: { ref: 'abc', requestId } }), 1000);
    const posted = globalThis.__postedMessages.at(-1)?.data as { type: string; payload: { ref: string } };
    expect(posted.type).toBe('getResetImpact');
    expect(posted.payload.ref).toBe('abc');
    reply('resetImpact', { requestId: lastRequestId(), lost: 2, isAncestor: false });
    await expect(req.promise).resolves.toMatchObject({ lost: 2, isAncestor: false });
  });

  it('ignores other types and other request ids', async () => {
    const req = requestFromHost('dirtyState', requestId => ({ type: 'checkDirty', payload: { requestId } }), 1000);
    const id = lastRequestId();
    reply('resetImpact', { requestId: id });
    reply('dirtyState', { requestId: 'someone-else', dirty: true });
    reply('dirtyState', { requestId: id, dirty: false });
    await expect(req.promise).resolves.toMatchObject({ dirty: false });
  });

  it('gives each request its own id', () => {
    const a = requestFromHost('dirtyState', requestId => ({ type: 'checkDirty', payload: { requestId } }), 1000);
    const first = lastRequestId();
    const b = requestFromHost('dirtyState', requestId => ({ type: 'checkDirty', payload: { requestId } }), 1000);
    expect(lastRequestId()).not.toBe(first);
    // Cancelled, so neither leaves its message listener and timer behind.
    a.cancel();
    b.cancel();
  });

  it('rejects with HostRequestTimeout when no reply arrives in time', async () => {
    const req = requestFromHost('dirtyState', requestId => ({ type: 'checkDirty', payload: { requestId } }), 1000);
    const assertion = expect(req.promise).rejects.toBeInstanceOf(HostRequestTimeout);
    vi.advanceTimersByTime(1000);
    await assertion;
  });

  it('stops listening once cancelled', async () => {
    const req = requestFromHost('dirtyState', requestId => ({ type: 'checkDirty', payload: { requestId } }), 1000);
    const id = lastRequestId();
    const settled = vi.fn();
    req.promise.then(settled, settled);
    req.cancel();
    reply('dirtyState', { requestId: id, dirty: true });
    vi.advanceTimersByTime(5000);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
  });
});

describe('onHostMessage', () => {
  it('hands each host message to the handler until stopped', () => {
    const seen: string[] = [];
    const stop = onHostMessage(msg => seen.push(msg.type));
    reply('repoChanged', undefined);
    window.dispatchEvent(new MessageEvent('message', { data: null }));
    stop();
    reply('repoChanged', undefined);
    expect(seen).toEqual(['repoChanged']);
  });
});
