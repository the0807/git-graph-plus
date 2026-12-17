import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { predictConflicts, CONFLICT_PREDICTION_TIMEOUT_MS } from '../conflict-prediction';
import { postFromHost, type HostPayload } from '../../../__tests__/host-reply';

function reply(payload: HostPayload<'conflictPrediction'>) {
  postFromHost('conflictPrediction', payload);
}
function lastRequestId(): string {
  return (globalThis.__postedMessages.at(-1)?.data as { payload: { requestId: string } }).payload.requestId;
}
const ask = (onResult: (p: unknown) => void) =>
  predictConflicts(requestId => ({ type: 'predictCherryPickConflicts', payload: { commits: ['a'], requestId } }), onResult);

describe('predictConflicts', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("reports the host's answer without the request id", async () => {
    const onResult = vi.fn();
    ask(onResult);
    reply({ requestId: lastRequestId(), hasConflict: true, files: ['x.ts'] });
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());
    expect(onResult).toHaveBeenCalledWith({ hasConflict: true, files: ['x.ts'], unknown: undefined });
  });

  it('reports "could not check", never "no conflict", when no answer arrives', async () => {
    const onResult = vi.fn();
    ask(onResult);
    await vi.advanceTimersByTimeAsync(CONFLICT_PREDICTION_TIMEOUT_MS);
    expect(onResult).toHaveBeenCalledWith({ hasConflict: false, files: [], unknown: true });
  });

  it('reports nothing once cancelled (the modal closed)', async () => {
    const onResult = vi.fn();
    const cancel = ask(onResult);
    const id = lastRequestId();
    cancel();
    reply({ requestId: id, hasConflict: true, files: [] });
    await vi.advanceTimersByTimeAsync(CONFLICT_PREDICTION_TIMEOUT_MS);
    expect(onResult).not.toHaveBeenCalled();
  });

  it('tells the host to stop a prediction still running when cancelled', () => {
    const cancel = ask(vi.fn());
    const id = lastRequestId();
    cancel();
    expect(globalThis.__postedMessages.at(-1)?.data).toEqual({ type: 'cancelConflictPrediction', payload: { requestId: id } });
  });

  it('sends no cancel once the answer has arrived', async () => {
    const onResult = vi.fn();
    const cancel = ask(onResult);
    reply({ requestId: lastRequestId(), hasConflict: false, files: [] });
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());
    const sent = globalThis.__postedMessages.length;
    cancel();
    expect(globalThis.__postedMessages).toHaveLength(sent);
  });
});
