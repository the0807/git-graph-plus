import type { ShowHead } from '../utils/message-bus';

export type RefreshScope = 'full' | 'status';

export interface RefreshOptions {
  /** The file watcher asked for it. */
  fromWatcher?: boolean;
  /** Show where HEAD is afterwards. */
  showHead?: ShowHead;
}

/** The one pass queued behind a running refresh. */
export interface QueuedRefresh {
  scope: RefreshScope;
  /** What a refresh merged into this pass asked for. */
  showHead?: ShowHead;
}

/**
 * Lets one panel refresh run at a time. Every refresh asked for while one runs
 * is merged into a single pass that runs after it: 'full' wins over 'status',
 * so a branch/ref change is never downgraded to a log-only update, and a
 * request to show HEAD is kept, a scroll to it before a tint.
 */
export class RefreshQueue {
  private running = false;
  private queued: QueuedRefresh | null = null;

  /** Start a refresh now (true), or merge it into the queued pass (false). */
  tryStart(scope: RefreshScope, showHead?: ShowHead): boolean {
    if (!this.running) {
      this.running = true;
      return true;
    }
    this.queued = {
      scope: this.queued?.scope === 'full' ? 'full' : scope,
      showHead: this.queued?.showHead === 'scroll' ? 'scroll' : showHead ?? this.queued?.showHead,
    };
    return false;
  }

  /** End the running refresh: the pass queued behind it, which the caller
   *  then runs, or null. */
  finish(): QueuedRefresh | null {
    this.running = false;
    const next = this.queued;
    this.queued = null;
    return next;
  }
}
