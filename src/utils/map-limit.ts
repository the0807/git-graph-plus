/**
 * `Promise.all(items.map(fn))` with at most `limit` calls in flight. Results
 * keep the input order. Used where each item spawns a git process, so a diff
 * touching thousands of files can't start thousands of processes at once.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  // Once one call fails the caller has its error: start no more calls whose
  // results nobody will read.
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i], i);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  const workers = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}

/**
 * Runs independent async calls with at most `limit` in flight; the rest wait
 * in arrival order. For calls that arrive one by one (e.g. per-row avatar
 * requests) rather than as one list like {@link mapLimit}.
 */
export function createLimiter(limit: number): <R>(fn: () => Promise<R>) => Promise<R> {
  let active = 0;
  const waiting: Array<() => void> = [];
  // A finished call hands its slot straight to the next waiter instead of
  // freeing it, so the count never depends on when the waiter resumes.
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active--;
  };
  return async <R>(fn: () => Promise<R>): Promise<R> => {
    if (active >= Math.max(1, limit)) await new Promise<void>(resolve => waiting.push(resolve));
    else active++;
    try {
      return await fn();
    } finally {
      release();
    }
  };
}
