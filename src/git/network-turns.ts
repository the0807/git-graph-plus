/** How long the user's command waits for a background fetch: one that takes
 *  longer is likely stuck at a remote that doesn't answer. */
export const LONGEST_WAIT_MS = 15_000;

/**
 * Keeps a background fetch apart from the fetches, pulls and pushes the user
 * starts in the same repository: git fails the one whose remote-tracking ref
 * the other moved meanwhile. Shared by every GitService of a repository.
 */
export class NetworkTurns {
  private static readonly background = new Map<string, Promise<unknown>>();
  /** How many of the user's commands run, or wait to. */
  private static readonly users = new Map<string, number>();

  constructor(private readonly repoKey: string) {}

  /** Run a command of the user's, after a background fetch that is under way. */
  async forUser<T>(run: () => Promise<T>): Promise<T> {
    const { background, users } = NetworkTurns;
    const key = this.repoKey;
    users.set(key, (users.get(key) ?? 0) + 1);
    try {
      const fetching = background.get(key);
      if (fetching) await settledWithin(fetching, LONGEST_WAIT_MS);
      return await run();
    } finally {
      const left = users.get(key)! - 1;
      if (left) users.set(key, left);
      else users.delete(key);
    }
  }

  /** Run a background fetch. False, without running it, while another command
   *  uses the network. */
  async inBackground(run: () => Promise<void>): Promise<boolean> {
    const { background, users } = NetworkTurns;
    if (users.has(this.repoKey) || background.has(this.repoKey)) return false;
    const fetching = run().finally(() => { background.delete(this.repoKey); });
    background.set(this.repoKey, fetching);
    await fetching;
    return true;
  }
}

/** Resolves once `work` ended, either way, or after `ms`. */
function settledWithin(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    work.then(done, done);
  });
}
