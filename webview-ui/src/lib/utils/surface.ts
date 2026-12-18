import { tick } from 'svelte';

/**
 * Run a promise nobody awaits (an event handler's async work) without losing
 * its failure: a rejection is rethrown as an uncaught error, which reaches the
 * webview's error reporting just as a throw from a synchronous handler would,
 * instead of vanishing as an unhandled rejection nobody looks at.
 */
export function surfaceFailure(promise: Promise<unknown>): void {
  promise.catch((err: unknown) => {
    queueMicrotask(() => { throw err; });
  });
}

/** Call `fn` once Svelte has applied pending state changes to the DOM. */
export function afterTick(fn: () => void): void {
  surfaceFailure(tick().then(fn));
}
