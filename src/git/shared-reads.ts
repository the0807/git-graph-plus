/** Reads of one repository that callers running at the same time share. */
export class SharedReads {
  // In-flight read-only operations, keyed by repo path + op name and shared by
  // every GitService instance (the sidebar and the graph panel each own one
  // for the same repo). Calls made while one is running, within one refresh
  // or across instances, share its git subprocess instead of starting another.
  private static readonly inflight = new Map<string, Promise<unknown>>();
  /** Per repo path, bumped by invalidate(): part of every dedupe key, so
   *  a read started before the bump is never joined after it. */
  private static readonly readGeneration = new Map<string, number>();

  /**
   * Stop sharing the ref reads already in flight: later calls start their
   * own. A refresh calls this before reading, because a read started before
   * the change it reacts to (a sidebar refresh that ran halfway through a
   * rebase, say) would hand it the refs from before that change.
   */
  invalidate(): void {
    const generations = SharedReads.readGeneration;
    generations.set(this.repoKey, (generations.get(this.repoKey) ?? 0) + 1);
  }

  dedupe<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const generation = SharedReads.readGeneration.get(this.repoKey) ?? 0;
    const fullKey = `${this.repoKey}\0${generation}\0${key}`;
    const existing = SharedReads.inflight.get(fullKey) as Promise<T> | undefined;
    if (existing) return existing;
    const p = fn().finally(() => { SharedReads.inflight.delete(fullKey); });
    SharedReads.inflight.set(fullKey, p);
    return p;
  }

  constructor(private readonly repoKey: string) {}
}
