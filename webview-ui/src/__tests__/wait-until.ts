import { waitFor, type waitForOptions } from '@testing-library/svelte';

/**
 * Wait until `fn` returns a truthy value, and return it. `waitFor` alone only
 * retries while its callback throws, so `waitFor(() => el)` resolves at once
 * with whatever `el` is, even null: it never waited.
 */
export function waitUntil<T>(fn: () => T, options?: waitForOptions): Promise<NonNullable<T>> {
  return waitFor(() => {
    const value = fn();
    if (!value) throw new Error('waitUntil: the condition never held');
    return value as NonNullable<T>;
  }, options);
}
