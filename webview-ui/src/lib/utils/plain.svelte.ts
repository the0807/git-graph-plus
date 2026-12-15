/**
 * A deep copy of `value` with every Svelte `$state` proxy unwrapped. A proxy
 * handed to `postMessage` or `setState` throws DataCloneError, and the message
 * is silently lost.
 */
export function toPlain<T>(value: T) {
  return $state.snapshot(value);
}
