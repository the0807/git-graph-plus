/**
 * Starts work nobody waits for (a refresh, a repo switch) and logs its
 * failure instead of leaving an unhandled rejection. Accepts undefined so
 * `runInBackground(panel?.refresh(), ...)` reads naturally.
 */
export function runInBackground(work: Promise<unknown> | undefined, what: string): void {
  void work?.catch((err: unknown) => {
    console.warn(`Git Graph+: ${what} failed:`, err instanceof Error ? err.message : err);
  });
}
