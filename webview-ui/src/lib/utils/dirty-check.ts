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
 * Asks once whether the working tree is dirty and reports the answer to
 * `onAnswer`, for a modal that shows its local-changes options only on a
 * dirty tree and confirms only once it knows. Returns the function that stops
 * waiting (call it when the modal closes).
 */
export function watchDirtyState(onAnswer: (dirty: boolean) => void): () => void {
  const req = requestFromHost('dirtyState', requestId => ({ type: 'checkDirty', payload: { requestId } }), REQUEST_TIMEOUT_MS);
  req.promise.then(p => onAnswer(Boolean(p.dirty)), () => {
    // No reply: never answered, so the modal can't confirm, as the checkout
    // flows do nothing rather than check out blind.
  });
  return req.cancel;
}
