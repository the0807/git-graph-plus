import { requestDirtyState } from './dirty-check';
import { onHostMessage } from './host-request';

/**
 * What a rebase editor does about uncommitted changes, on which `git rebase -i`
 * refuses to start (#131). Autostash is on by default: without it, the rebase
 * cannot run at all.
 */
export class RebaseAutostash {
  dirty = $state(false);
  autostash = $state(true);
  readonly blocked = $derived(this.dirty && !this.autostash);
  // Only the newest check may update `dirty`, so a slow older answer cannot
  // overwrite a newer one.
  private seq = 0;

  /** Look now, and again whenever the graph refreshes: the panel does that after
   *  any change of the working tree (logData) or of a ref, such as a commit or
   *  stash (fullRefresh). Returns the function that stops it. */
  watch(): () => void {
    void this.refresh();
    return onHostMessage(msg => {
      if (msg?.type === 'logData' || msg?.type === 'fullRefresh') void this.refresh();
    });
  }

  /** Never rejects, so callers can `void` it. A failed check counts as clean:
   *  git still refuses a dirty rebase and reports it. */
  async refresh(): Promise<void> {
    const seq = ++this.seq;
    const dirty = await requestDirtyState().catch(() => false);
    if (seq === this.seq) this.dirty = dirty;
  }

  /** What goes into the rebase request. */
  get payload(): { autostash?: true } {
    return this.dirty && this.autostash ? { autostash: true } : {};
  }
}
