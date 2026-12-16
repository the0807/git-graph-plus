import { requestFromHost } from './host-request';

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Issues a `checkDirty` request and resolves with the dirty state of the working tree.
 * Each call gets a unique request ID so concurrent in-flight requests don't interfere
 * with each other (e.g., rapid successive checkout clicks). Rejects on timeout.
 */
export function requestDirtyState(): Promise<boolean> {
  return requestFromHost('dirtyState', requestId => ({ type: 'checkDirty', payload: { requestId } }), REQUEST_TIMEOUT_MS)
    .promise.then(p => Boolean(p.dirty));
}

/**
 * Asks once whether the working tree is dirty and reports a dirty tree to
 * `onDirty`, for a modal that shows its local-changes options only then.
 * Returns the function that stops waiting (call it when the modal closes).
 */
export function watchDirtyState(onDirty: () => void): () => void {
  const req = requestFromHost('dirtyState', requestId => ({ type: 'checkDirty', payload: { requestId } }), REQUEST_TIMEOUT_MS);
  req.promise.then(p => { if (p.dirty) onDirty(); }, () => {
    // No reply: the options stay hidden, as for a clean tree.
  });
  return req.cancel;
}
