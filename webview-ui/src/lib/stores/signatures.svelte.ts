import { SvelteMap } from 'svelte/reactivity';
import { getVsCodeApi } from '../vscode-api';
import type { SignatureStatus } from '../types';

/** Collect first reads for this long before asking the extension, so a scroll
 *  becomes a few batched requests instead of one per row. */
const FLUSH_DELAY_MS = 100;

/**
 * Graph signature status, fetched lazily (issue #73). Verifying `%G?` for the
 * whole log made large repos time out, so the log no longer carries it.
 *
 * `status(hash)` is read directly in row markup, like `avatarStore.url`. The
 * graph only renders visible rows, so only those hashes are ever requested.
 * A signature doesn't change for a given commit, so results are cached by hash
 * across refreshes and dropped only on repo switch (`clear`).
 */
class SignatureStore {
  private cache = new SvelteMap<string, SignatureStatus>();
  private requested = new Set<string>();
  private queue: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  status(hash: string): SignatureStatus | undefined {
    const hit = this.cache.get(hash);
    if (hit === undefined && !this.requested.has(hash)) {
      this.requested.add(hash);
      this.queue.push(hash);
      this.timer ??= setTimeout(() => this.flush(), FLUSH_DELAY_MS);
    }
    return hit;
  }

  receive(statuses: Record<string, SignatureStatus>): void {
    for (const [hash, status] of Object.entries(statuses)) this.cache.set(hash, status);
  }

  /** Forget hashes that were requested but never answered (a failed batch),
   *  so they are asked for again the next time a row reads them. */
  retryMissing(): void {
    for (const hash of [...this.requested]) {
      if (!this.cache.has(hash) && !this.queue.includes(hash)) this.requested.delete(hash);
    }
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queue = [];
    this.requested.clear();
    this.cache.clear();
  }

  private flush(): void {
    this.timer = null;
    if (this.queue.length === 0) return;
    const hashes = this.queue;
    this.queue = [];
    getVsCodeApi().postMessage({ type: 'getSignatureStatuses', payload: { hashes } });
  }
}

export const signatureStore = new SignatureStore();
